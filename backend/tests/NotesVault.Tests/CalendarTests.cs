using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Calendars;
using NotesVault.Data;

namespace NotesVault.Tests;

public sealed class CalendarTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private static string File(params string[] events) =>
		string.Join("\r\n", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", .. events.Select(e => $"BEGIN:VEVENT\r\nDTSTAMP:20260101T000000Z\r\n{e.ReplaceLineEndings("\r\n")}\r\nEND:VEVENT"), "END:VCALENDAR", ""]);

	private static HttpResponseMessage Ok(string text) => new(HttpStatusCode.OK) { Content = new StringContent(text) };

	private static List<string> Read(string from, string to, params string[] events)
	{
		var reader = CalendarReader.Read(File(events))!;
		var (found, unreadable) = reader.Between(Guid.Empty, DateOnly.Parse(from), DateOnly.Parse(to), default);
		Assert.Equal(0, unreadable);
		return [.. found.OrderBy(e => e.Start, StringComparer.Ordinal).Select(e => $"{e.Title} {e.Start} {e.End}")];
	}

	private static async Task<CalendarDto> AddAsync(HttpClient user, string url = "https://calendar.example/private-abc/basic.ics", string? name = "Work") =>
		(await (await user.PostAsJsonAsync("/api/calendars", new { url, name, color = "green" })).Content.ReadFromJsonAsync<CalendarDto>())!;

	private static Task<CalendarEventsDto?> EventsAsync(HttpClient user, string from = "2026-12-01", string to = "2027-01-01") =>
		user.GetFromJsonAsync<CalendarEventsDto>($"/api/calendars/events?from={from}&to={to}");

	[Fact]
	public void Times_are_told_for_every_zone()
	{
		Assert.Equal(
			["Trip 2026-12-24 2026-12-27", "Day 2026-12-29 2026-12-30", "Anywhere 2026-12-30T09:00:00 2026-12-30T10:00:00", "Cairo 2026-12-30T10:00:00Z 2026-12-30T11:30:00Z", "Outlook 2026-12-30T12:00:00Z 2026-12-30T13:00:00Z", "Utc 2026-12-30T20:00:00Z 2026-12-30T21:00:00Z"],
			Read("2026-12-01", "2027-01-01",
				"UID:1\nSUMMARY:Utc\nDTSTART:20261230T200000Z\nDTEND:20261230T210000Z",
				"UID:2\nSUMMARY:Cairo\nDTSTART;TZID=Africa/Cairo:20261230T120000\nDURATION:PT1H30M",
				"UID:3\nSUMMARY:Outlook\nDTSTART;TZID=Egypt Standard Time:20261230T140000\nDTEND;TZID=Egypt Standard Time:20261230T150000",
				"UID:4\nSUMMARY:Anywhere\nDTSTART:20261230T090000\nDTEND:20261230T100000",
				"UID:5\nSUMMARY:Day\nDTSTART;VALUE=DATE:20261229",
				"UID:6\nSUMMARY:Trip\nDTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261227"));
	}

	[Fact]
	public void Repeated_events_keep_their_hour_and_follow_their_exceptions()
	{
		Assert.Equal(
			["Class 2026-03-23T17:00:00Z 2026-03-23T18:00:00Z", "Moved 2026-04-01T08:00:00Z 2026-04-01T09:00:00Z", "Class 2026-04-13T16:00:00Z 2026-04-13T17:00:00Z"],
			Read("2026-03-18", "2026-04-15",
				"UID:1\nSUMMARY:Class\nDTSTART;TZID=Europe/London:20260105T170000\nDTEND;TZID=Europe/London:20260105T180000\nRRULE:FREQ=WEEKLY;BYDAY=MO\nEXDATE;TZID=Europe/London:20260406T170000",
				"UID:1\nRECURRENCE-ID;TZID=Europe/London:20260330T170000\nSUMMARY:Moved\nDTSTART:20260401T080000Z\nDTEND:20260401T090000Z"));
	}

	[Fact]
	public void What_began_before_and_goes_on_is_there()
	{
		Assert.Equal(["Long 2026-11-01 2027-02-01"], Read("2026-12-10", "2026-12-12", "UID:1\nSUMMARY:Long\nDTSTART;VALUE=DATE:20261101\nDTEND;VALUE=DATE:20270201"));
		Assert.Empty(Read("2026-12-10", "2026-12-12", "UID:1\nSUMMARY:Over\nDTSTART;VALUE=DATE:20261101\nDTEND;VALUE=DATE:20261201"));
	}

	[Fact]
	public void One_event_that_cannot_be_read_does_not_hide_the_others()
	{
		var reader = CalendarReader.Read(File(
			"UID:1\nSUMMARY:Odd\nDTSTART;TZID=Customized Time Zone:20261230T120000\nDTEND;TZID=Customized Time Zone:20261230T130000",
			"UID:2\nSUMMARY:Never\nDTSTART:20260101T100000Z\nRRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30",
			"UID:3\nSUMMARY:Cancelled\nSTATUS:CANCELLED\nDTSTART:20261230T100000Z",
			"UID:4\nDTSTART:20261230T100000Z\nLOCATION:Room 1\nURL:https://meet.example/x",
			"UID:5\nSUMMARY:Link\nDTSTART:20261230T110000Z\nURL:javascript:alert(1)"))!;
		var (events, _) = reader.Between(Guid.Empty, new(2026, 12, 1), new(2027, 1, 1), default);
		Assert.Contains(events, e => e is { Title: "Busy", Place: "Room 1", Link: "https://meet.example/x" });
		Assert.Contains(events, e => e is { Title: "Link", Link: null });
		Assert.DoesNotContain(events, e => e.Title is "Cancelled" or "Never");
	}

	[Fact]
	public void A_file_with_an_event_every_second_ends()
	{
		var reader = CalendarReader.Read(File("UID:1\nSUMMARY:x\nDTSTART:20261201T000000Z\nRRULE:FREQ=SECONDLY", "UID:2\nSUMMARY:y\nDTSTART:20261201T000000Z"))!;
		Assert.Equal(CalendarReader.MaxEvents, reader.Between(Guid.Empty, new(2026, 12, 1), new(2027, 1, 1), default).Events.Count);
	}

	[Fact]
	public async Task A_calendar_is_added_shown_changed_and_removed()
	{
		var asked = new List<string>();
		server.Calendars = r =>
		{
			asked.Add(r.RequestUri!.AbsoluteUri);
			return Ok(File("UID:1\nSUMMARY:Lunch\nDTSTART:20261230T120000Z\nDTEND:20261230T130000Z"));
		};
		var user = await server.UserClientAsync();
		var response = await user.PostAsJsonAsync("/api/calendars", new { url = " webcal://calendar.example/private-abc/basic.ics ", name = "Work", color = "green" });
		Assert.DoesNotContain("private-abc", await response.Content.ReadAsStringAsync());
		var added = (await response.Content.ReadFromJsonAsync<CalendarDto>())!;
		Assert.Equal(("Work", "green", "calendar.example", true), (added.Name, added.Color, added.Host, added.IsOn));

		var lunch = Assert.Single((await EventsAsync(user))!.Events);
		Assert.Equal((added.Id, "Lunch"), (lunch.Calendar, lunch.Title));
		await EventsAsync(user, "2027-01-01", "2027-02-01");
		Assert.Equal("https://calendar.example/private-abc/basic.ics", Assert.Single(asked)); // the rest came from memory

		await user.PutAsJsonAsync($"/api/calendars/{added.Id}", new { isOn = false });
		Assert.Empty((await EventsAsync(user))!.Events);
		Assert.Equal(added with { IsOn = false }, Assert.Single((await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!));
		await user.DeleteAsync($"/api/calendars/{added.Id}");
		Assert.Empty((await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!);
	}

	[Fact]
	public async Task The_address_is_kept_as_a_secret()
	{
		server.Calendars = _ => Ok(File());
		var user = await server.UserClientAsync();
		var added = await AddAsync(user);
		Assert.DoesNotContain("private-abc", await user.GetStringAsync("/api/calendars"));
		using var scope = server.Services.CreateScope();
		var row = await scope.ServiceProvider.GetRequiredService<NotesDbContext>().CalendarFeeds.AsNoTracking().SingleAsync(f => f.Id == added.Id);
		Assert.DoesNotContain("private-abc", row.EncryptedUrl);
	}

	[Fact]
	public async Task Others_cannot_reach_a_calendar()
	{
		server.Calendars = _ => Ok(File("UID:1\nSUMMARY:Mine\nDTSTART:20261230T120000Z"));
		var added = await AddAsync(await server.UserClientAsync());
		var other = await server.UserClientAsync();
		Assert.Empty((await other.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!);
		Assert.Empty((await EventsAsync(other))!.Events);
		Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"/api/calendars/{added.Id}", new { name = "x" })).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/api/calendars/{added.Id}")).StatusCode);
		Assert.Equal(HttpStatusCode.Unauthorized, (await server.CreateClient().GetAsync("/api/calendars")).StatusCode);
	}

	[Fact]
	public async Task What_is_not_a_calendar_is_explained()
	{
		var user = await server.UserClientAsync();
		async Task FailsAsync(string expected, string url = "https://x.example/a.ics")
		{
			var response = await user.PostAsJsonAsync("/api/calendars", new { url });
			Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
			Assert.Contains(expected, await response.Content.ReadAsStringAsync());
		}

		foreach (var url in new[] { "", "x.example", "http://x.example/a.ics", "file:///etc/passwd", "https://me:pw@x.example/a.ics" })
		{
			await FailsAsync("Enter the address of a calendar", url);
		}

		server.Calendars = _ => Ok("<html>Sign in</html>");
		await FailsAsync("ends with .ics");
		server.Calendars = _ => new HttpResponseMessage(HttpStatusCode.NotFound);
		await FailsAsync("no calendar at this address any more");
		server.Calendars = _ => throw new HttpRequestException("no");
		await FailsAsync("cannot be reached now");
	}

	[Fact]
	public async Task Without_a_connection_the_other_calendars_are_still_there()
	{
		server.Calendars = _ => Ok(File("UID:1\nSUMMARY:Here\nDTSTART:20261230T120000Z"));
		var user = await server.UserClientAsync();
		var (good, bad) = (await AddAsync(user), await AddAsync(user, "https://down.example/a.ics"));
		using (var scope = server.Services.CreateScope())
		{
			scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove($"calendar:{bad.Id}");
		}

		server.Calendars = r => r.RequestUri!.Host == "down.example" ? new HttpResponseMessage(HttpStatusCode.BadGateway) : Ok(File());
		var found = (await EventsAsync(user))!;
		Assert.Equal(good.Id, Assert.Single(found.Events).Calendar);
		Assert.Contains("502", Assert.Single(found.Problems, p => p.Key == bad.Id).Value);
	}

	[Fact]
	public async Task The_admin_can_turn_them_off()
	{
		using var off = new ApiFactory { Settings = { ["Features:calendars"] = "false" } };
		Assert.Equal(HttpStatusCode.Forbidden, (await (await off.UserClientAsync()).GetAsync("/api/calendars")).StatusCode);
	}
}
