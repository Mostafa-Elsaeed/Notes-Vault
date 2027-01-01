using System.Globalization;
using System.Text.Json;

namespace NotesVault.Api.Calendars.Accounts;

/// <summary>The calendars of Outlook.com and Microsoft 365.</summary>
public class MicrosoftCalendars(IHttpClientFactory http) : CalendarProvider(http)
{
	private const string Api = "https://graph.microsoft.com/v1.0";
	private const string EventScope = "Calendars.ReadWrite";
	private const int PerPage = 500;

	public override string Id => "microsoft";
	public override string Name => "Outlook";
	protected override string Scope => $"offline_access https://graph.microsoft.com/{EventScope}";
	protected override string[] Needed => [EventScope];
	protected override Dictionary<string, string?> SignInExtras => new() { ["response_mode"] = "query", ["prompt"] = "select_account" };

	protected override string SignInPage(CalendarApp app) => $"https://login.microsoftonline.com/{Uri.EscapeDataString(app.Tenant)}/oauth2/v2.0/authorize";
	protected override string TokenAddress(CalendarApp app) => $"https://login.microsoftonline.com/{Uri.EscapeDataString(app.Tenant)}/oauth2/v2.0/token";

	public override async Task<RemoteAccount> GetAccountAsync(string token, CancellationToken ct)
	{
		var items = List(await CallAsync(HttpMethod.Get, $"{Api}/me/calendars?$top=100", token, null, ct), "value").Where(c => Text(c, "id") is not null).ToList();
		// The first one that is the person's own says whose account it is.
		var main = items.Where(c => Is(c, "isDefaultCalendar")).Concat(items.Where(c => Is(c, "canShare"))).Concat(items).FirstOrDefault();
		var name = Find(main, "owner") is { } owner ? Text(owner, "address") : null;
		return new RemoteAccount(name ?? Name, items.Select(c => new RemoteCalendar(Text(c, "id")!, Text(c, "name") ?? "Calendar", Is(c, "canEdit"), IsShown: Text(c, "id") == Text(main, "id"))).ToList());
	}

	public override async Task<List<CalendarEventDto>> GetEventsAsync(string token, CalendarRef calendar, DateOnly from, DateOnly to, CancellationToken ct)
	{
		var events = new List<CalendarEventDto>();
		var next = $"{Api}/me/calendars/{Uri.EscapeDataString(calendar.RemoteId)}/calendarView?startDateTime={from:yyyy-MM-dd}T00:00:00Z&endDateTime={to:yyyy-MM-dd}T00:00:00Z"
			+ $"&$top={PerPage}&$select=id,subject,start,end,isAllDay,isCancelled,isOrganizer,type,location,webLink,attendees";
		do
		{
			var answer = await CallAsync(HttpMethod.Get, next, token, null, ct, ("Prefer", "outlook.timezone=\"UTC\""));
			events.AddRange(List(answer, "value").Select(e => ToDto(calendar, e)).OfType<CalendarEventDto>());
			next = Text(answer, "@odata.nextLink");
			// The token only goes to Microsoft, whatever an answer says.
		} while (next?.StartsWith(Api + "/", StringComparison.Ordinal) == true && events.Count < CalendarReader.MaxEvents);
		return events;
	}

	public override Task AddAsync(string token, string calendar, EventChange what, CancellationToken ct) =>
		CallAsync(HttpMethod.Post, $"{Api}/me/calendars/{Uri.EscapeDataString(calendar)}/events", token, Body(what), ct);

	public override Task ChangeAsync(string token, string calendar, string id, EventChange change, CancellationToken ct) =>
		CallAsync(HttpMethod.Patch, EventOf(calendar, id), token, Body(change), ct);

	public override Task DeleteAsync(string token, string calendar, string id, CancellationToken ct) =>
		CallAsync(HttpMethod.Delete, EventOf(calendar, id), token, null, ct);

	private static string EventOf(string calendar, string id) => $"{Api}/me/calendars/{Uri.EscapeDataString(calendar)}/events/{Uri.EscapeDataString(id)}";

	private static CalendarEventDto? ToDto(CalendarRef calendar, JsonElement e)
	{
		if (Is(e, "isCancelled") || Time(e, "start") is not { } start || Time(e, "end") is not { } end)
		{
			return null;
		}

		var allDay = Is(e, "isAllDay");
		string Written(DateTime at) => allDay ? at.ToString("yyyy-MM-dd") : CalendarReader.Write(at);
		return new CalendarEventDto(calendar.Id, CalendarReader.Short(Text(e, "subject")) ?? "Busy", Written(start), Written(end), allDay,
			Find(e, "location") is { } location ? CalendarReader.Short(Text(location, "displayName")) : null, Text(e, "webLink"),
			Id: Text(e, "id"),
			CanChange: calendar.CanChange && Is(e, "isOrganizer", usual: true),
			IsRepeating: Text(e, "type") is "occurrence" or "exception",
			HasGuests: List(e, "attendees").Any());
	}

	private static DateTime? Time(JsonElement e, string name) =>
		Find(e, name) is { } time && DateTime.TryParse(Text(time, "dateTime"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var at) ? at : null;

	private static Dictionary<string, object?> Body(EventChange change)
	{
		var body = new Dictionary<string, object?>();
		if (change.Title is not null)
		{
			body["subject"] = change.Title;
		}

		if (change.Place is not null)
		{
			body["location"] = new { displayName = change.Place };
		}

		if (change.Times is { } times)
		{
			body["isAllDay"] = times.AllDay;
			(body["start"], body["end"]) = (InUtc(times.Start), InUtc(times.End));
		}

		return body;
	}

	private static object InUtc(DateTime at) => new { dateTime = at.ToString("yyyy-MM-dd'T'HH:mm:ss"), timeZone = "UTC" };
}
