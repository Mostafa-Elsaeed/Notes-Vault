using Ical.Net;
using Ical.Net.CalendarComponents;
using Ical.Net.DataTypes;
using Ical.Net.Evaluation;

namespace NotesVault.Api.Calendars;

/// <param name="Start">A day for a whole day ("2026-12-30"); a time with "Z"; or a time without a zone, which is the same everywhere.</param>
/// <param name="End">Not in it any more. For whole days the day after the last.</param>
/// <param name="Id">At the provider. Only for calendars of a connected account.</param>
/// <param name="CanChange">Whether this person can change it from here.</param>
public record CalendarEventDto(Guid Calendar, string Title, string Start, string End, bool AllDay, string? Place, string? Link,
	string? Id = null, bool CanChange = false, bool IsRepeating = false, bool HasGuests = false);

/// <summary>The events of a calendar file, with those that repeat.</summary>
public class CalendarReader
{
	/// <summary>In one answer. More cannot be shown, and a broken file could have an event every second.</summary>
	public const int MaxEvents = 3000;

	private const int MaxText = 500;

	private static readonly EvaluationOptions Options = new() { MaxUnmatchedIncrementsLimit = 1000 };

	/// <summary>An event together with its changed repeats, so that one that cannot be read does not hide the others.</summary>
	private readonly List<Calendar> _events;

	/// <summary>The library works on its objects while it reads them.</summary>
	private readonly Lock _lock = new();

	private CalendarReader(List<Calendar> events) => _events = events;

	/// <returns>Null when the text is not a calendar.</returns>
	public static CalendarReader? Read(string text)
	{
		if (!text.Contains("BEGIN:VCALENDAR", StringComparison.OrdinalIgnoreCase))
		{
			return null;
		}

		try
		{
			var events = CalendarCollection.Load(text).SelectMany(c => c.Events).Where(e => e.Start is not null).ToList();
			return new CalendarReader(events.GroupBy(e => e.Uid).Select(group =>
			{
				var calendar = new Calendar();
				calendar.Events.AddRange(group);
				return calendar;
			}).ToList());
		}
		catch (Exception e) when (e is not OutOfMemoryException)
		{
			// The library has many kinds of errors for what it does not understand.
			return null;
		}
	}

	/// <summary>What happens between two days, the last one not included. A day more on both sides: the browser knows its own time zone.</summary>
	public (List<CalendarEventDto> Events, int Unreadable) Between(Guid id, DateOnly from, DateOnly to, CancellationToken ct)
	{
		var (first, end) = (from.AddDays(-1), to.AddDays(1));
		var events = new List<CalendarEventDto>();
		var unreadable = 0;
		lock (_lock)
		{
			foreach (var calendar in _events)
			{
				ct.ThrowIfCancellationRequested();
				if (events.Count >= MaxEvents)
				{
					break;
				}

				try
				{
					var found = calendar.GetOccurrences<CalendarEvent>(new CalDateTime(first), Options)
						.TakeWhileBefore(new CalDateTime(end))
						.Take(MaxEvents - events.Count)
						.Where(o => o.Source is CalendarEvent e && !string.Equals(e.Status, "CANCELLED", StringComparison.OrdinalIgnoreCase))
						.Select(o => ToDto(id, o))
						.ToList();
					events.AddRange(found);
				}
				catch (Exception e) when (e is not (OutOfMemoryException or OperationCanceledException))
				{
					unreadable++;
				}
			}
		}

		return (events, unreadable);
	}

	private static CalendarEventDto ToDto(Guid id, Occurrence occurrence)
	{
		var source = (CalendarEvent)occurrence.Source;
		var start = occurrence.Period.StartTime;
		var end = occurrence.Period.EffectiveEndTime ?? start;
		var allDay = !start.HasTime;
		if (allDay && end.Date <= start.Date)
		{
			end = start.AddDays(1);
		}

		var link = source.Url is { IsAbsoluteUri: true, Scheme: "https" or "http" } url ? url.AbsoluteUri : null;
		return new CalendarEventDto(id, Short(source.Summary) ?? "Busy", Write(start), Write(end), allDay, Short(source.Location), link);
	}

	public static string? Short(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim() is var t && t.Length > MaxText ? t[..MaxText] : text.Trim();

	/// <param name="at">In UTC.</param>
	public static string Write(DateTime at) => at.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'");

	private static string Write(CalDateTime time) =>
		!time.HasTime ? time.Date.ToString("yyyy-MM-dd")
		: time.IsFloating ? time.Value.ToString("yyyy-MM-dd'T'HH:mm:ss")
		: Write(time.AsUtc);
}
