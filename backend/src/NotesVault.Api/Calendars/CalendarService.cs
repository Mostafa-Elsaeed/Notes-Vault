using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Clipper;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars;

/// <summary>Without the address, which is as good as a password. <c>Host</c> tells where it leads.</summary>
/// <param name="Account">The connected account it belongs to, or null for one that was added by its address.</param>
public record CalendarDto(Guid Id, string Name, string Color, string Host, bool IsOn, Guid? Account = null, bool CanChange = false);

public record AddCalendarRequest(string? Url, string? Name, string? Color);

/// <summary>What is not given stays as it is.</summary>
public record ChangeCalendarRequest(string? Name, string? Color, bool? IsOn);

/// <param name="Problems">By the id of the calendar.</param>
public record CalendarEventsDto(List<CalendarEventDto> Events, Dictionary<Guid, string> Problems);

/// <summary>
/// Calendars that a user has elsewhere. Some are read from an address that Google, Outlook and others give for it, where nothing can be
/// written. The others belong to an account that was connected: see <see cref="AccountEvents"/>.
/// </summary>
public class CalendarService(NotesDbContext db, AccountEvents accounts, IHttpClientFactory http, IMemoryCache cache, IDataProtectionProvider protection, IConfiguration config, TimeProvider time)
{
	public const string HttpClientName = "calendars";
	public const int MaxCalendars = 20;
	public const int MaxBytes = 10 * 1024 * 1024;
	public const int MaxDays = 100;

	/// <summary>For self-hosted calendars in the same network.</summary>
	public const string AllowPrivateKey = "Calendars:AllowPrivateAddresses";

	public static readonly TimeSpan FreshFor = TimeSpan.FromMinutes(10);

	/// <summary>Events are kept in memory only, and not for longer than someone looks at them.</summary>
	private static readonly TimeSpan KeptFor = TimeSpan.FromHours(1);

	/// <summary>After a problem, so that a server that is down is not asked with every look.</summary>
	private static readonly TimeSpan TryAgainAfter = TimeSpan.FromMinutes(1);

	public static readonly string[] Colors = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];

	/// <summary>What was downloaded last. After a problem the older events stay.</summary>
	private record Kept(CalendarReader? Reader, string? Problem, DateTimeOffset NextAt);

	private IDataProtector Protector => protection.CreateProtector("NotesVault.Calendars.Url");

	public Task<List<CalendarDto>> ListAsync(Guid userId, CancellationToken ct) =>
		db.CalendarFeeds.AsNoTracking().Where(f => f.UserId == userId).OrderBy(f => f.CreatedAt)
			.Select(f => new CalendarDto(f.Id, f.Name, f.Color, f.Host, f.IsOn, f.AccountId, f.CanChange)).ToListAsync(ct);

	public async Task<CalendarDto> AddAsync(Guid userId, AddCalendarRequest request, CancellationToken ct)
	{
		var url = ParseUrl(request.Url);
		if (await db.CalendarFeeds.CountAsync(f => f.UserId == userId && f.AccountId == null, ct) >= MaxCalendars)
		{
			throw Bad($"You can have {MaxCalendars} calendars. Remove one first.");
		}

		// Now, while the person can still look for the right address.
		var (reader, problem) = await DownloadAsync(url, ct);
		if (reader is null)
		{
			throw Bad(problem!);
		}

		var feed = new CalendarFeed
		{
			Id = Guid.NewGuid(),
			UserId = userId,
			Name = NameOf(request.Name) ?? url.Host,
			Color = ColorOf(request.Color) ?? "blue",
			Host = url.Host,
			EncryptedUrl = Protector.Protect(url.AbsoluteUri),
			CreatedAt = time.GetUtcNow().UtcDateTime,
		};
		db.CalendarFeeds.Add(feed);
		await db.SaveChangesAsync(ct);
		Keep(feed.Id, new Kept(reader, null, time.GetUtcNow() + FreshFor));
		return ToDto(feed);
	}

	public async Task<CalendarDto> ChangeAsync(Guid userId, Guid id, ChangeCalendarRequest request, CancellationToken ct)
	{
		var feed = await FindAsync(userId, id, ct);
		feed.Name = NameOf(request.Name) ?? feed.Name;
		feed.Color = ColorOf(request.Color) ?? feed.Color;
		feed.IsOn = request.IsOn ?? feed.IsOn;
		await db.SaveChangesAsync(ct);
		return ToDto(feed);
	}

	public async Task RemoveAsync(Guid userId, Guid id, CancellationToken ct)
	{
		db.CalendarFeeds.Remove(await FindAsync(userId, id, ct));
		await db.SaveChangesAsync(ct);
		cache.Remove(KeyOf(id));
	}

	/// <summary>The events of all calendars that are on, between two days.</summary>
	public async Task<CalendarEventsDto> GetEventsAsync(Guid userId, DateOnly from, DateOnly to, CancellationToken ct)
	{
		if (to <= from || to.DayNumber - from.DayNumber > MaxDays || from.Year < 1900 || to.Year > 2200)
		{
			throw Bad($"Ask for 1 to {MaxDays} days.");
		}

		var feeds = await db.CalendarFeeds.AsNoTracking().Where(f => f.UserId == userId && f.IsOn).OrderBy(f => f.CreatedAt).ToListAsync(ct);
		var events = new List<CalendarEventDto>();
		var problems = new Dictionary<Guid, string>();
		foreach (var (id, found, problem) in await accounts.GetAsync(feeds.Where(f => f.AccountId is not null).ToList(), from, to, ct))
		{
			events.AddRange(found);
			if (problem is not null)
			{
				problems[id] = problem;
			}
		}

		var all = await Task.WhenAll(feeds.Where(f => f.AccountId is null).Select(async f => (f.Id, Kept: await GetAsync(f, ct))));
		foreach (var (id, kept) in all)
		{
			if (kept.Problem is not null)
			{
				problems[id] = kept.Problem;
			}

			if (kept.Reader is null)
			{
				continue;
			}

			var (found, unreadable) = kept.Reader.Between(id, from, to, ct);
			events.AddRange(found);
			if (unreadable > 0)
			{
				problems.TryAdd(id, unreadable == 1 ? "One event could not be read." : $"{unreadable} events could not be read.");
			}
		}

		return new CalendarEventsDto(events, problems);
	}

	private async Task<Kept> GetAsync(CalendarFeed feed, CancellationToken ct)
	{
		var now = time.GetUtcNow();
		var before = cache.Get<Kept>(KeyOf(feed.Id));
		if (before is not null && now < before.NextAt)
		{
			return before;
		}

		var url = feed.EncryptedUrl is null ? null : Decrypt(feed.EncryptedUrl);
		var (reader, problem) = url is null ? (null, "Add this calendar again: the server cannot read its address any more.") : await DownloadAsync(url, ct);
		return Keep(feed.Id, new Kept(reader ?? before?.Reader, problem, now + (problem is null ? FreshFor : TryAgainAfter)));
	}

	private Kept Keep(Guid id, Kept kept) => cache.Set(KeyOf(id), kept, new MemoryCacheEntryOptions { SlidingExpiration = KeptFor });

	private static string KeyOf(Guid id) => $"calendar:{id}";

	private async Task<(CalendarReader? Reader, string? Problem)> DownloadAsync(Uri url, CancellationToken ct)
	{
		try
		{
			using var client = http.CreateClient(HttpClientName);
			using var response = await client.GetAsync(url, ct);
			if (!response.IsSuccessStatusCode)
			{
				return (null, (int)response.StatusCode is 401 or 403 or 404 or 410
					? "There is no calendar at this address any more, or it needs a sign-in."
					: $"{url.Host} answered with an error ({(int)response.StatusCode}).");
			}

			// Always UTF-8 in this format, whatever the server says about it.
			var text = System.Text.Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync(ct));
			var reader = CalendarReader.Read(text);
			return (reader, reader is null ? "There is no calendar at this address. Take the one that ends with .ics." : null);
		}
		catch (PublicWeb.BlockedException)
		{
			return (null, "This address is not on the public internet.");
		}
		catch (HttpRequestException e)
		{
			return (null, e.InnerException is PublicWeb.BlockedException ? "This address is not on the public internet."
				: e.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded ? "This calendar is too large."
				: $"{url.Host} cannot be reached now.");
		}
		catch (OperationCanceledException) when (!ct.IsCancellationRequested)
		{
			return (null, $"{url.Host} did not answer in time.");
		}
	}

	private Uri ParseUrl(string? raw)
	{
		var text = raw?.Trim() ?? "";
		// What "subscribe" links begin with: the same address for calendar apps.
		if (text.StartsWith("webcal://", StringComparison.OrdinalIgnoreCase))
		{
			text = "https://" + text["webcal://".Length..];
		}

		var isHttpAllowed = config.GetValue(AllowPrivateKey, false);
		return text.Length <= 2000 && Uri.TryCreate(text, UriKind.Absolute, out var url) && url.UserInfo.Length == 0
			&& (url.Scheme == Uri.UriSchemeHttps || (isHttpAllowed && url.Scheme == Uri.UriSchemeHttp))
			? url
			: throw Bad("Enter the address of a calendar. It starts with https:// or webcal://.");
	}

	private Uri? Decrypt(string encrypted)
	{
		try
		{
			return new Uri(Protector.Unprotect(encrypted));
		}
		catch (CryptographicException)
		{
			return null;
		}
	}

	private async Task<CalendarFeed> FindAsync(Guid userId, Guid id, CancellationToken ct) =>
		await db.CalendarFeeds.FirstOrDefaultAsync(f => f.Id == id && f.UserId == userId, ct) ?? throw new VaultException(VaultError.NotFound, "This calendar does not exist.");

	private static string? NameOf(string? name) => name?.Trim() is { Length: > 0 } text ? text[..Math.Min(text.Length, 100)] : null;

	private static string? ColorOf(string? color) => color is null ? null : Colors.Contains(color) ? color : throw Bad("Unknown colour.");

	private static CalendarDto ToDto(CalendarFeed f) => new(f.Id, f.Name, f.Color, f.Host, f.IsOn, f.AccountId, f.CanChange);

	private static VaultException Bad(string message) => new(VaultError.BadRequest, message);
}
