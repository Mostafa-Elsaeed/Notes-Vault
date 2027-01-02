using System.Globalization;
using System.Text.Json;

namespace NotesVault.Api.Calendars.Accounts;

public class GoogleCalendars(IHttpClientFactory http) : CalendarProvider(http)
{
	private const string Api = "https://www.googleapis.com/calendar/v3";
	private const string ListScope = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
	private const string EventScope = "https://www.googleapis.com/auth/calendar.events";

	/// <summary>For syncing tasks. Asked for, but not required: the calendar works without it.</summary>
	public const string TasksScope = "https://www.googleapis.com/auth/tasks";
	private const int PerPage = 2500;

	public const string Provider = "google";

	public override string Id => Provider;
	public override string Name => "Google";
	protected override string Scope => $"{ListScope} {EventScope} {TasksScope}";
	protected override string[] Needed => [ListScope, EventScope];

	/// <summary>Google only gives a token for later when it asks the person, every time.</summary>
	protected override Dictionary<string, string?> SignInExtras => new() { ["access_type"] = "offline", ["prompt"] = "consent select_account" };

	protected override string SignInPage(CalendarApp app) => "https://accounts.google.com/o/oauth2/v2/auth";
	protected override string TokenAddress(CalendarApp app) => "https://oauth2.googleapis.com/token";

	public override Task ForgetAsync(string refreshToken, CancellationToken ct) =>
		PostFormAsync("https://oauth2.googleapis.com/revoke", new() { ["token"] = refreshToken }, ct);

	public override async Task<RemoteAccount> GetAccountAsync(string token, CancellationToken ct)
	{
		var items = List(await CallAsync(HttpMethod.Get, $"{Api}/users/me/calendarList?maxResults=250&minAccessRole=reader", token, null, ct), "items").ToList();
		// The main calendar has the address of the account as its id.
		var main = items.FirstOrDefault(c => Is(c, "primary"));
		return new RemoteAccount(Text(main, "id") ?? Name, items.Where(c => Text(c, "id") is not null).OrderByDescending(c => Is(c, "primary")).Select(c => new RemoteCalendar(
			Text(c, "id")!,
			Text(c, "summaryOverride") ?? Text(c, "summary") ?? "Calendar",
			CanChange: Text(c, "accessRole") is "owner" or "writer",
			IsShown: Is(c, "primary") || Is(c, "selected"))).ToList());
	}

	public override async Task<List<CalendarEventDto>> GetEventsAsync(string token, CalendarRef calendar, DateOnly from, DateOnly to, CancellationToken ct)
	{
		var events = new List<CalendarEventDto>();
		string? page = null;
		do
		{
			var answer = await CallAsync(HttpMethod.Get, EventsOf(calendar.RemoteId) + QueryString.Create(new Dictionary<string, string?>
			{
				["singleEvents"] = "true",
				["timeMin"] = $"{from:yyyy-MM-dd}T00:00:00Z",
				["timeMax"] = $"{to:yyyy-MM-dd}T00:00:00Z",
				["maxResults"] = PerPage.ToString(CultureInfo.InvariantCulture),
				["pageToken"] = page,
			}.Where(p => p.Value is not null)), token, null, ct);
			events.AddRange(List(answer, "items").Select(e => ToDto(calendar, e)).OfType<CalendarEventDto>());
			page = Text(answer, "nextPageToken");
		} while (page is not null && events.Count < CalendarReader.MaxEvents);
		return events;
	}

	public override Task AddAsync(string token, string calendar, EventChange what, CancellationToken ct) =>
		CallAsync(HttpMethod.Post, EventsOf(calendar), token, Body(what), ct);

	public override Task ChangeAsync(string token, string calendar, string id, EventChange change, CancellationToken ct) =>
		CallAsync(HttpMethod.Patch, EventOf(calendar, id), token, Body(change), ct);

	public override Task DeleteAsync(string token, string calendar, string id, CancellationToken ct) =>
		CallAsync(HttpMethod.Delete, EventOf(calendar, id), token, null, ct);

	private static string EventsOf(string calendar) => $"{Api}/calendars/{Uri.EscapeDataString(calendar)}/events";
	private static string EventOf(string calendar, string id) => $"{EventsOf(calendar)}/{Uri.EscapeDataString(id)}?sendUpdates=all";

	/// <returns>Null for what is no event, such as where someone works on a day.</returns>
	private static CalendarEventDto? ToDto(CalendarRef calendar, JsonElement e)
	{
		var type = Text(e, "eventType") ?? "default";
		if (Text(e, "status") == "cancelled" || type == "workingLocation" || Find(e, "start") is not { } start || Find(e, "end") is not { } end)
		{
			return null;
		}

		var day = Text(start, "date");
		if ((day ?? Utc(start)) is not { } begins || (day is null ? Utc(end) : Text(end, "date")) is not { } ends)
		{
			return null;
		}

		// A meeting of someone else would only change in one's own calendar.
		var isOwn = Find(e, "organizer") is not { } organizer || Is(organizer, "self") || Is(e, "guestsCanModify");
		return new CalendarEventDto(calendar.Id, CalendarReader.Short(Text(e, "summary")) ?? "Busy", begins, ends, day is not null, CalendarReader.Short(Text(e, "location")), Text(e, "htmlLink"),
			Id: Text(e, "id"),
			CanChange: calendar.CanChange && type == "default" && isOwn && !Is(e, "locked"),
			IsRepeating: Text(e, "recurringEventId") is not null,
			HasGuests: List(e, "attendees").Any(a => !Is(a, "self") && !Is(a, "resource")));
	}

	private static string? Utc(JsonElement time) =>
		DateTimeOffset.TryParse(Text(time, "dateTime"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at) ? CalendarReader.Write(at.UtcDateTime) : null;

	private static Dictionary<string, object?> Body(EventChange change)
	{
		var body = new Dictionary<string, object?>();
		if (change.Title is not null)
		{
			body["summary"] = change.Title;
		}

		if (change.Place is not null)
		{
			body["location"] = change.Place;
		}

		if (change.Times is { } times)
		{
			(body["start"], body["end"]) = (Time(times.Start, times.AllDay), Time(times.End, times.AllDay));
		}

		return body;
	}

	/// <summary>The other kind has to be emptied when a whole day gets a time.</summary>
	private static object Time(DateTime at, bool allDay) =>
		allDay ? new { date = (string?)at.ToString("yyyy-MM-dd"), dateTime = (string?)null } : new { date = (string?)null, dateTime = (string?)CalendarReader.Write(at) };
}
