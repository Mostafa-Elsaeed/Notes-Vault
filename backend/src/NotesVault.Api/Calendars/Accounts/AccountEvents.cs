using System.Collections.Concurrent;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Accounts;

/// <summary>What is not given stays as it is. The times are written as in <see cref="CalendarEventDto"/>, and only together.</summary>
public record EventRequest(string? Title, string? Place, string? Start, string? End, bool? AllDay);

/// <param name="Problem">When these are the events from before, or none.</param>
public record AccountEventsResult(Guid Calendar, List<CalendarEventDto> Events, string? Problem);

/// <summary>The events in the calendars of connected accounts: reading and changing them.</summary>
public class AccountEvents(NotesDbContext db, CalendarAccounts accounts, IMemoryCache cache)
{
	private const int MaxText = 500;

	/// <summary>Short, because people change events with their phone and then look here.</summary>
	private static readonly TimeSpan FreshFor = TimeSpan.FromMinutes(1);

	/// <summary>By the days that were asked for.</summary>
	private sealed class Kept : ConcurrentDictionary<(DateOnly From, DateOnly To), List<CalendarEventDto>>;

	public async Task<List<AccountEventsResult>> GetAsync(List<CalendarFeed> calendars, DateOnly from, DateOnly to, CancellationToken ct)
	{
		// A day more on both sides: the browser knows its own time zone.
		var days = (From: from.AddDays(-1), To: to.AddDays(1));
		var results = new List<AccountEventsResult>();
		var asked = new List<Task<AccountEventsResult>>();
		foreach (var account in calendars.GroupBy(c => c.AccountId!.Value))
		{
			var missing = new List<CalendarFeed>();
			foreach (var calendar in account)
			{
				if (cache.Get<Kept>(KeyOf(calendar.Id))?.GetValueOrDefault(days) is { } known)
				{
					results.Add(new(calendar.Id, known, null));
				}
				else
				{
					missing.Add(calendar);
				}
			}

			if (missing.Count == 0)
			{
				continue;
			}

			try
			{
				// One account after the other, because this uses the database. The calendars then at the same time.
				var (provider, token) = await accounts.OpenAsync(account.Key, ct);
				asked.AddRange(missing.Select(c => ReadAsync(provider, token, c, days.From, days.To, ct)));
			}
			catch (CalendarProviderException e)
			{
				results.AddRange(missing.Select(c => new AccountEventsResult(c.Id, [], e.Message)));
			}
		}

		results.AddRange(await Task.WhenAll(asked));
		return results;
	}

	public Task AddAsync(Guid userId, Guid calendarId, EventRequest request, CancellationToken ct)
	{
		var what = Read(request);
		return what is { Title: not null, Times: not null }
			? WriteAsync(userId, calendarId, (provider, token, calendar) => provider.AddAsync(token, calendar, what, ct), ct)
			: throw Bad("An event needs a title and a time.");
	}

	public Task ChangeAsync(Guid userId, Guid calendarId, string eventId, EventRequest request, CancellationToken ct)
	{
		var change = Read(request);
		return WriteAsync(userId, calendarId, (provider, token, calendar) => provider.ChangeAsync(token, calendar, eventId, change, ct), ct);
	}

	public Task DeleteAsync(Guid userId, Guid calendarId, string eventId, CancellationToken ct) =>
		WriteAsync(userId, calendarId, (provider, token, calendar) => provider.DeleteAsync(token, calendar, eventId, ct), ct);

	private async Task WriteAsync(Guid userId, Guid calendarId, Func<ICalendarProvider, string, string, Task> write, CancellationToken ct)
	{
		var calendar = await db.CalendarFeeds.AsNoTracking().FirstOrDefaultAsync(f => f.Id == calendarId && f.UserId == userId, ct)
			?? throw new VaultException(VaultError.NotFound, "This calendar does not exist.");
		if (calendar is not { AccountId: { } account, RemoteId: { } remote, CanChange: true })
		{
			throw Bad("Events of this calendar cannot be changed from Quanta.");
		}

		try
		{
			await CalendarAccounts.AskAsync(async () =>
			{
				var (provider, token) = await accounts.OpenAsync(account, ct);
				await write(provider, token, remote);
				return true;
			});
		}
		catch (VaultException)
		{
			accounts.Drop(account);
			throw;
		}
		finally
		{
			// Also after an error: nobody knows then what is there.
			cache.Remove(KeyOf(calendarId));
		}
	}

	private async Task<AccountEventsResult> ReadAsync(ICalendarProvider provider, string token, CalendarFeed calendar, DateOnly from, DateOnly to, CancellationToken ct)
	{
		// Taken before, so that a change meanwhile does not keep the events from before it.
		var kept = cache.GetOrCreate(KeyOf(calendar.Id), entry =>
		{
			entry.AbsoluteExpirationRelativeToNow = FreshFor;
			return new Kept();
		})!;
		try
		{
			var events = await provider.GetEventsAsync(token, new CalendarRef(calendar.Id, calendar.RemoteId!, calendar.CanChange), from, to, ct);
			kept[(from, to)] = events;
			return new(calendar.Id, events, null);
		}
		catch (CalendarProviderException e)
		{
			accounts.Drop(calendar.AccountId!.Value);
			return new(calendar.Id, [], e.Message);
		}
	}

	private static string KeyOf(Guid calendarId) => $"calendar-events:{calendarId}";

	// ---------- what the browser sends ----------

	private static EventChange Read(EventRequest request)
	{
		var title = request.Title?.Trim();
		if (title is "" || title?.Length > MaxText || request.Place?.Length > MaxText)
		{
			throw Bad(title is "" ? "Give the event a title." : "This text is too long.");
		}

		return new EventChange(title, request.Place?.Trim(), ReadTimes(request));
	}

	private static EventTimes? ReadTimes(EventRequest request)
	{
		if (request is { Start: null, End: null, AllDay: null })
		{
			return null;
		}

		var allDay = request.AllDay == true;
		var isRight = Read(request.Start, allDay, out var start) & Read(request.End, allDay, out var end);
		return isRight && (allDay ? end > start : end >= start) ? new EventTimes(start, end, allDay) : throw Bad("The event has to end after it starts.");
	}

	private static bool Read(string? text, bool allDay, out DateTime at) => allDay
		? DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out at)
		: DateTime.TryParseExact(text, "yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out at);

	private static VaultException Bad(string message) => new(VaultError.BadRequest, message);
}
