using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Accounts;

/// <param name="Name">The address of the account.</param>
/// <param name="NeedsSignIn">Its events are not read until the person has signed in there again.</param>
public record CalendarAccountDto(Guid Id, string Provider, string Name, bool NeedsSignIn);

/// <param name="Providers">Where people of this server can sign in.</param>
public record CalendarAccountsDto(List<string> Providers, List<CalendarAccountDto> Accounts);

/// <param name="Address">Of Quanta, as the browser sees it.</param>
public record ConnectCalendarRequest(string? Provider, string? Address);

public record SignInPageDto(string Url);

/// <summary>What the provider put into the address when it sent the browser back.</summary>
public record FinishCalendarRequest(string? State, string? Code);

/// <summary>Signing in to Google and Microsoft for their calendars, and the tokens that come from it.</summary>
public class CalendarAccounts(NotesDbContext db, CalendarApps apps, IMemoryCache cache, IDataProtectionProvider protection, TimeProvider time)
{
	/// <summary>The page of the app where the browser comes back to. Whoever runs the server enters it at the provider, so it must not change.</summary>
	public const string ReturnPath = "/calendar-account";

	public const int MaxAccounts = 10;
	public const int MaxCalendarsEach = 50;

	private static readonly TimeSpan TimeToSignIn = TimeSpan.FromMinutes(15);

	/// <summary>So that a token does not end on its way.</summary>
	private static readonly TimeSpan Before = TimeSpan.FromMinutes(1);

	/// <summary>Goes through the browser, encrypted. It belongs to one person, so that nobody can be made to connect the account of someone else.</summary>
	private record Begun(Guid User, string Provider, string ReturnTo, string Verifier);

	private IDataProtector Tokens => protection.CreateProtector("NotesVault.Calendars.Token");
	private ITimeLimitedDataProtector States => protection.CreateProtector("NotesVault.Calendars.SignIn").ToTimeLimitedDataProtector();

	public async Task<CalendarAccountsDto> ListAsync(Guid userId, CancellationToken ct) => new(
		await apps.ReadyAsync(ct),
		await db.CalendarAccounts.AsNoTracking().Where(a => a.UserId == userId).OrderBy(a => a.CreatedAt)
			.Select(a => new CalendarAccountDto(a.Id, a.Provider, a.Name, a.NeedsSignIn)).ToListAsync(ct));

	public async Task<SignInPageDto> BeginAsync(Guid userId, ConnectCalendarRequest request, CancellationToken ct)
	{
		var provider = apps.Provider(request.Provider);
		var app = await AppOfAsync(provider, ct);
		var returnTo = ReturnAddress(request.Address);
		var verifier = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
		var state = States.Protect(JsonSerializer.Serialize(new Begun(userId, provider.Id, returnTo, verifier)), TimeToSignIn);
		var challenge = WebEncoders.Base64UrlEncode(SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(verifier)));
		return new SignInPageDto(provider.SignInUrl(app, returnTo, state, challenge));
	}

	/// <summary>Signing in to an account that is there already renews it, and looks for new calendars.</summary>
	public async Task<CalendarAccountDto> FinishAsync(Guid userId, FinishCalendarRequest request, CancellationToken ct)
	{
		var begun = Read(request.State);
		if (begun is null || begun.User != userId || string.IsNullOrEmpty(request.Code))
		{
			throw Bad("This sign-in has ended, or was begun by someone else. Connect again in the settings.");
		}

		var provider = apps.Provider(begun.Provider);
		var app = await AppOfAsync(provider, ct);
		var (tokens, remote) = await AskAsync(async () =>
		{
			var tokens = await provider.SignInAsync(app, begun.ReturnTo, request.Code, begun.Verifier, ct);
			return (tokens, await provider.GetAccountAsync(tokens.Access, ct));
		});
		var name = Cut(remote.Name, 255);
		var account = await db.CalendarAccounts.FirstOrDefaultAsync(a => a.UserId == userId && a.Provider == provider.Id && a.Name == name, ct);
		if (account is null)
		{
			if (await db.CalendarAccounts.CountAsync(a => a.UserId == userId, ct) >= MaxAccounts)
			{
				throw Bad($"You can connect {MaxAccounts} accounts. Remove one first.");
			}

			account = new CalendarAccount { Id = Guid.NewGuid(), UserId = userId, Provider = provider.Id, Name = name, EncryptedToken = "", CreatedAt = Now };
			db.CalendarAccounts.Add(account);
		}

		account.EncryptedToken = Tokens.Protect(tokens.Refresh!);
		account.NeedsSignIn = false;
		await SetCalendarsAsync(account, provider, remote.Calendars, ct);
		await db.SaveChangesAsync(ct);
		Keep(account.Id, tokens);
		return new CalendarAccountDto(account.Id, account.Provider, account.Name, account.NeedsSignIn);
	}

	/// <summary>With its calendars here. At the provider everything stays.</summary>
	public async Task RemoveAsync(Guid userId, Guid id, CancellationToken ct)
	{
		var account = await db.CalendarAccounts.FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId, ct) ?? throw new VaultException(VaultError.NotFound, "This account is not connected.");
		db.CalendarAccounts.Remove(account);
		await db.SaveChangesAsync(ct);
		cache.Remove(KeyOf(id));
		if (Decrypt(account.EncryptedToken) is { } token)
		{
			try
			{
				await apps.Provider(account.Provider).ForgetAsync(token, ct);
			}
			catch (CalendarProviderException)
			{
				// It is gone here, which is what was asked for.
			}
		}
	}

	/// <summary>A token for the next minutes. Not at the same time as something else with the database.</summary>
	/// <exception cref="CalendarProviderException">When the person has to sign in again, or the provider does not answer.</exception>
	public async Task<(ICalendarProvider Provider, string Token)> OpenAsync(Guid accountId, CancellationToken ct)
	{
		var account = await db.CalendarAccounts.AsNoTracking().FirstAsync(a => a.Id == accountId, ct);
		var provider = apps.Provider(account.Provider);
		if (account.NeedsSignIn)
		{
			throw new CalendarProviderException($"Sign in to {provider.Name} again.", needsSignIn: true);
		}

		if (cache.Get<string>(KeyOf(accountId)) is { } known)
		{
			return (provider, known);
		}

		var app = await apps.FindAsync(provider.Id, ct) ?? throw new CalendarProviderException($"This server is not connected with {provider.Name} any more.");
		try
		{
			var refresh = Decrypt(account.EncryptedToken) ?? throw new CalendarProviderException($"Sign in to {provider.Name} again.", needsSignIn: true);
			var tokens = await provider.RefreshAsync(app, refresh, ct);
			if (tokens.Refresh is not null && tokens.Refresh != refresh)
			{
				var encrypted = Tokens.Protect(tokens.Refresh);
				// Not when the person has signed in again meanwhile.
				await db.CalendarAccounts.Where(a => a.Id == accountId && a.EncryptedToken == account.EncryptedToken).ExecuteUpdateAsync(s => s.SetProperty(a => a.EncryptedToken, encrypted), ct);
			}

			Keep(accountId, tokens);
			return (provider, tokens.Access);
		}
		catch (CalendarProviderException e) when (e.NeedsSignIn)
		{
			await db.CalendarAccounts.Where(a => a.Id == accountId && a.EncryptedToken == account.EncryptedToken).ExecuteUpdateAsync(s => s.SetProperty(a => a.NeedsSignIn, true), ct);
			throw;
		}
	}

	/// <summary>After the provider did not take it. The next one says whether the person has to sign in.</summary>
	public void Drop(Guid accountId) => cache.Remove(KeyOf(accountId));

	/// <summary>Errors of a provider as answers of this server.</summary>
	public static async Task<T> AskAsync<T>(Func<Task<T>> work)
	{
		try
		{
			return await work();
		}
		catch (CalendarProviderException e)
		{
			throw Bad(e.Message);
		}
	}

	/// <summary>Names, colours and what is hidden stay as the person has chosen them.</summary>
	private async Task SetCalendarsAsync(CalendarAccount account, ICalendarProvider provider, List<RemoteCalendar> calendars, CancellationToken ct)
	{
		var before = await db.CalendarFeeds.Where(f => f.AccountId == account.Id).ToListAsync(ct);
		var now = calendars.Take(MaxCalendarsEach).ToList();
		db.CalendarFeeds.RemoveRange(before.Where(f => now.All(c => c.Id != f.RemoteId)));
		var number = await db.CalendarFeeds.CountAsync(f => f.UserId == account.UserId, ct);
		foreach (var calendar in now)
		{
			if (before.FirstOrDefault(f => f.RemoteId == calendar.Id) is { } known)
			{
				known.CanChange = calendar.CanChange;
				continue;
			}

			db.CalendarFeeds.Add(new CalendarFeed
			{
				Id = Guid.NewGuid(),
				UserId = account.UserId,
				AccountId = account.Id,
				RemoteId = calendar.Id,
				CanChange = calendar.CanChange,
				Name = Cut(calendar.Name, 100),
				Color = CalendarService.Colors[number++ % CalendarService.Colors.Length],
				Host = provider.Name,
				IsOn = calendar.IsShown,
				CreatedAt = Now,
			});
		}
	}

	private async Task<CalendarApp> AppOfAsync(ICalendarProvider provider, CancellationToken ct) =>
		await apps.FindAsync(provider.Id, ct) ?? throw Bad($"This server is not connected with {provider.Name}. Its admin can do that in the settings.");

	/// <summary>The provider only sends the browser to addresses that were entered there. This tells early when it cannot work.</summary>
	private static string ReturnAddress(string? address) =>
		Uri.TryCreate(address, UriKind.Absolute, out var url) && (url.Scheme == Uri.UriSchemeHttps || (url.Scheme == Uri.UriSchemeHttp && url.IsLoopback))
			? url.GetLeftPart(UriPartial.Authority) + ReturnPath
			: throw Bad("Google and Microsoft only work with an address that starts with https://.");

	private Begun? Read(string? state)
	{
		try
		{
			return JsonSerializer.Deserialize<Begun>(States.Unprotect(state ?? ""));
		}
		catch (Exception e) when (e is CryptographicException or JsonException or FormatException)
		{
			return null;
		}
	}

	private string? Decrypt(string encrypted)
	{
		try
		{
			return Tokens.Unprotect(encrypted);
		}
		catch (CryptographicException)
		{
			return null;
		}
	}

	/// <summary>In memory only.</summary>
	private void Keep(Guid accountId, Tokens tokens)
	{
		if (tokens.For > Before)
		{
			cache.Set(KeyOf(accountId), tokens.Access, tokens.For - Before);
		}
	}

	private DateTime Now => time.GetUtcNow().UtcDateTime;
	private static string KeyOf(Guid accountId) => $"calendar-token:{accountId}";
	private static string Cut(string text, int length) => text.Length > length ? text[..length] : text;
	private static VaultException Bad(string message) => new(VaultError.BadRequest, message);
}
