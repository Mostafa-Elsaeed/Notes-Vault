using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Calendars;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Data;

namespace NotesVault.Tests;

/// <summary>Each test has a server of its own, because the providers and their app details are for a whole server.</summary>
public sealed class CalendarAccountTests : IDisposable
{
	private const string Address = "https://notes.example";
	private readonly ApiFactory _server = new();

	private FakeCalendars Remote => _server.Providers;

	public CalendarAccountTests()
	{
		Remote.Calendars =
		[
			new JsonObject { ["id"] = "me@example.test", ["summary"] = "Me", ["primary"] = true, ["accessRole"] = "owner", ["name"] = "Calendar", ["canEdit"] = true, ["isDefaultCalendar"] = true, ["owner"] = new JsonObject { ["address"] = "me@example.test" } },
			new JsonObject { ["id"] = "holidays/1", ["summary"] = "Holidays", ["selected"] = true, ["accessRole"] = "reader", ["name"] = "Holidays", ["canEdit"] = false },
		];
	}

	public void Dispose() => _server.Dispose();

	private async Task<HttpClient> UserAsync(string provider = "google")
	{
		var admin = await _server.AdminClientAsync();
		(await admin.PutAsJsonAsync($"/api/admin/calendars/{provider}", new { clientId = "app-id", secret = FakeCalendars.Secret })).EnsureSuccessStatusCode();
		return await _server.UserClientAsync();
	}

	private static async Task<Dictionary<string, string>> BeginAsync(HttpClient user, string provider)
	{
		var response = await user.PostAsJsonAsync("/api/calendars/accounts/connect", new { provider, address = Address });
		var page = (await response.Content.ReadFromJsonAsync<SignInPageDto>())!;
		return QueryHelpers.ParseQuery(new Uri(page.Url).Query).ToDictionary(p => p.Key, p => p.Value.ToString());
	}

	private static Task<HttpResponseMessage> FinishAsync(HttpClient user, string state) => user.PostAsJsonAsync("/api/calendars/accounts/finish", new { state, code = "the-code" });

	private async Task<(HttpClient User, List<CalendarDto> Calendars)> ConnectedAsync(string provider = "google")
	{
		var user = await UserAsync(provider);
		(await FinishAsync(user, (await BeginAsync(user, provider))["state"])).EnsureSuccessStatusCode();
		return (user, (await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!);
	}

	private static async Task<CalendarEventsDto> EventsAsync(HttpClient user) => (await user.GetFromJsonAsync<CalendarEventsDto>("/api/calendars/events?from=2026-12-01&to=2027-01-01"))!;

	private static JsonObject Event(string id, string title, object start, object end) => new()
	{
		["id"] = id,
		["summary"] = title,
		["subject"] = title,
		["start"] = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(start)),
		["end"] = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(end)),
	};

	[Fact]
	public async Task Only_admins_enter_the_app_and_its_secret_stays_on_the_server()
	{
		var user = await UserAsync();
		Assert.Equal(["google"], (await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Providers);
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/calendars")).StatusCode);
		var admin = await _server.AdminClientAsync();
		var text = await admin.GetStringAsync("/api/admin/calendars");
		Assert.Contains("app-id", text);
		Assert.DoesNotContain(FakeCalendars.Secret, text);
		using (var scope = _server.Services.CreateScope())
		{
			var values = await scope.ServiceProvider.GetRequiredService<NotesDbContext>().ServerSettings.Select(s => s.Value).ToListAsync();
			Assert.DoesNotContain(values, v => v.Contains(FakeCalendars.Secret));
		}

		// Without a new secret, the old one stays.
		await admin.PutAsJsonAsync("/api/admin/calendars/google", new { clientId = "other", secret = "" });
		(await FinishAsync(user, (await BeginAsync(user, "google"))["state"])).EnsureSuccessStatusCode();
		await admin.DeleteAsync("/api/admin/calendars/google");
		Assert.Empty((await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Providers);
	}

	[Fact]
	public async Task Signing_in_brings_the_calendars_of_the_account()
	{
		var user = await UserAsync();
		var asked = await BeginAsync(user, "google");
		Assert.Equal((Address + CalendarAccounts.ReturnPath, "app-id", "offline", "S256"), (asked["redirect_uri"], asked["client_id"], asked["access_type"], asked["code_challenge_method"]));
		var account = (await (await FinishAsync(user, asked["state"])).Content.ReadFromJsonAsync<CalendarAccountDto>())!;
		Assert.Equal(("google", "me@example.test", false), (account.Provider, account.Name, account.NeedsSignIn));
		Assert.Equal(asked["code_challenge"], WebEncoders.Base64UrlEncode(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(Remote.Form["code_verifier"]))));

		var calendars = (await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!.OrderBy(c => c.Name).ToList();
		Assert.Equal([("Holidays", false, true), ("Me", true, true)], calendars.Select(c => (c.Name, c.CanChange, c.IsOn)));

		// Again: the same account, with what the person has chosen here.
		await user.PutAsJsonAsync($"/api/calendars/{calendars[1].Id}", new { name = "Mine", isOn = false });
		Remote.Calendars.RemoveAt(1);
		(await FinishAsync(user, (await BeginAsync(user, "google"))["state"])).EnsureSuccessStatusCode();
		var left = Assert.Single((await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!);
		Assert.Equal((calendars[1].Id, "Mine", false), (left.Id, left.Name, left.IsOn));
		Assert.Single((await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Accounts);
	}

	[Fact]
	public async Task Nobody_can_finish_the_sign_in_of_someone_else()
	{
		var user = await UserAsync();
		var state = (await BeginAsync(user, "google"))["state"];
		var other = await _server.UserClientAsync();
		Assert.Equal(HttpStatusCode.BadRequest, (await FinishAsync(other, state)).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await FinishAsync(user, "made-up")).StatusCode);
		Assert.Equal(0, Remote.Tokens);
	}

	[Theory]
	[InlineData("http://notes.example")]
	[InlineData("javascript:alert(1)")]
	[InlineData("")]
	public async Task The_browser_only_comes_back_to_a_safe_address(string address)
	{
		var user = await UserAsync();
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync("/api/calendars/accounts/connect", new { provider = "google", address })).StatusCode);
	}

	[Fact]
	public async Task A_permission_that_was_left_out_is_told()
	{
		Remote.Scope = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
		var user = await UserAsync();
		var response = await FinishAsync(user, (await BeginAsync(user, "google"))["state"]);
		Assert.Contains("did not allow everything", await response.Content.ReadAsStringAsync());
		Assert.Empty((await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Accounts);
	}

	[Fact]
	public async Task Google_events_say_whether_they_can_be_changed()
	{
		var (user, _) = await ConnectedAsync();
		var lunch = Event("1", "Lunch", new { dateTime = "2026-12-30T12:00:00+02:00" }, new { dateTime = "2026-12-30T13:00:00+02:00" });
		var theirs = Event("2", "Theirs", new { date = "2026-12-24" }, new { date = "2026-12-26" });
		theirs["organizer"] = new JsonObject { ["email"] = "boss@example.test" };
		theirs["attendees"] = new JsonArray(new JsonObject { ["self"] = true }, new JsonObject { ["email"] = "boss@example.test" });
		var gone = Event("3", "Gone", new { date = "2026-12-24" }, new { date = "2026-12-26" });
		gone["status"] = "cancelled";
		Remote.Events = [lunch, theirs, gone];
		var events = (await EventsAsync(user)).Events.Where(e => e.CanChange || e.Title == "Theirs").DistinctBy(e => e.Title).ToList();
		Assert.Equal([("Lunch", "2026-12-30T10:00:00Z", false), ("Theirs", "2026-12-24", true)], events.OrderBy(e => e.Title).Select(e => (e.Title, e.Start, e.HasGuests)));
		Assert.False(events.Single(e => e.Title == "Theirs").CanChange);
	}

	[Fact]
	public async Task Events_are_added_changed_and_deleted()
	{
		var (user, calendars) = await ConnectedAsync();
		var mine = calendars.Single(c => c.CanChange);
		await EventsAsync(user);
		await EventsAsync(user);
		Assert.Single(Remote.Asked, a => a.Contains("me%40example.test/events")); // the second time from memory

		Remote.Asked.Clear();
		(await user.PostAsJsonAsync($"/api/calendars/{mine.Id}/events", new { title = " Call ", place = "", start = "2026-12-30T10:00:00Z", end = "2026-12-30T11:00:00Z", allDay = false })).EnsureSuccessStatusCode();
		Assert.Equal(("Call", "2026-12-30T10:00:00Z"), ((string?)Remote.Sent!["summary"], (string?)Remote.Sent["start"]!["dateTime"]));
		await EventsAsync(user);
		Assert.Single(Remote.Asked, a => a.StartsWith("GET") && a.Contains("me%40example.test/events")); // asked again after the change

		(await user.PatchAsJsonAsync($"/api/calendars/{mine.Id}/events?event=a%2Fb", new { start = "2026-12-30", end = "2026-12-31", allDay = true })).EnsureSuccessStatusCode();
		Assert.Equal("""{"start":{"date":"2026-12-30","dateTime":null},"end":{"date":"2026-12-31","dateTime":null}}""", Remote.Sent!.ToJsonString()); // the title is not touched
		(await user.DeleteAsync($"/api/calendars/{mine.Id}/events?event=a%2Fb")).EnsureSuccessStatusCode();
		Assert.Equal("DELETE www.googleapis.com/calendar/v3/calendars/me%40example.test/events/a%2Fb?sendUpdates=all", Remote.Asked[^1]);
	}

	[Fact]
	public async Task Outlook_works_the_same()
	{
		var (user, calendars) = await ConnectedAsync("microsoft");
		Assert.Equal([("Calendar", true, true), ("Holidays", false, false)], calendars.OrderBy(c => c.Name).Select(c => (c.Name, c.CanChange, c.IsOn)));
		var day = Event("1", "Trip", new { dateTime = "2026-12-24T00:00:00.0000000", timeZone = "UTC" }, new { dateTime = "2026-12-26T00:00:00.0000000", timeZone = "UTC" });
		(day["isAllDay"], day["type"], day["isOrganizer"]) = (true, "occurrence", true);
		Remote.Events = [day];
		var trip = Assert.Single((await EventsAsync(user)).Events);
		Assert.Equal(("2026-12-24", "2026-12-26", true, true, true), (trip.Start, trip.End, trip.AllDay, trip.CanChange, trip.IsRepeating));

		var mine = calendars.Single(c => c.CanChange);
		(await user.PatchAsJsonAsync($"/api/calendars/{mine.Id}/events?event=1", new { title = "Journey", start = "2026-12-24T08:00:00Z", end = "2026-12-24T09:00:00Z", allDay = false })).EnsureSuccessStatusCode();
		Assert.Equal("""{"subject":"Journey","isAllDay":false,"start":{"dateTime":"2026-12-24T08:00:00","timeZone":"UTC"},"end":{"dateTime":"2026-12-24T09:00:00","timeZone":"UTC"}}""", Remote.Sent!.ToJsonString());
	}

	[Fact]
	public async Task Only_calendars_of_ones_own_that_allow_it_are_changed()
	{
		var (user, calendars) = await ConnectedAsync();
		var what = new { title = "x", start = "2026-12-30", end = "2026-12-31", allDay = true };
		var other = await _server.UserClientAsync();
		Remote.Asked.Clear();
		Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsJsonAsync($"/api/calendars/{calendars.Single(c => c.CanChange).Id}/events", what)).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync($"/api/calendars/{calendars.Single(c => !c.CanChange).Id}/events", what)).StatusCode);
		var account = (await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Accounts.Single();
		Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/api/calendars/accounts/{account.Id}")).StatusCode);
		Assert.Empty(Remote.Asked);
	}

	[Theory]
	[InlineData("2026-12-30", "2026-12-30", true)]
	[InlineData("2026-12-30T10:00:00Z", "2026-12-30T09:00:00Z", false)]
	[InlineData("2026-12-30T10:00:00Z", null, false)]
	[InlineData("tomorrow", "2026-12-31", true)]
	public async Task Times_that_make_no_sense_are_not_sent(string start, string? end, bool allDay)
	{
		var (user, calendars) = await ConnectedAsync();
		Remote.Asked.Clear();
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync($"/api/calendars/{calendars.Single(c => c.CanChange).Id}/events", new { title = "x", start, end, allDay })).StatusCode);
		Assert.Empty(Remote.Asked);
	}

	[Fact]
	public async Task When_the_permission_ends_the_person_is_asked_to_sign_in_again()
	{
		var (user, _) = await ConnectedAsync();
		Remote.Fails = HttpStatusCode.Unauthorized; // drops the token that is known
		Assert.Equal(2, (await EventsAsync(user)).Problems.Count);
		(Remote.Fails, Remote.IsRevoked) = (null, true);
		Assert.All((await EventsAsync(user)).Problems.Values, p => Assert.Equal("Sign in to Google again.", p));
		Assert.True((await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Accounts.Single().NeedsSignIn);

		Remote.IsRevoked = false;
		(await FinishAsync(user, (await BeginAsync(user, "google"))["state"])).EnsureSuccessStatusCode();
		Assert.Empty((await EventsAsync(user)).Problems);
	}

	[Fact]
	public async Task Removing_an_account_takes_its_calendars_and_its_permission_away()
	{
		var (user, _) = await ConnectedAsync();
		var account = (await user.GetFromJsonAsync<CalendarAccountsDto>("/api/calendars/accounts"))!.Accounts.Single();
		using (var scope = _server.Services.CreateScope())
		{
			Assert.DoesNotContain("refresh-", (await scope.ServiceProvider.GetRequiredService<NotesDbContext>().CalendarAccounts.SingleAsync()).EncryptedToken);
		}

		(await user.DeleteAsync($"/api/calendars/accounts/{account.Id}")).EnsureSuccessStatusCode();
		Assert.Empty((await user.GetFromJsonAsync<List<CalendarDto>>("/api/calendars"))!);
		Assert.Contains("/revoke", Remote.Asked[^1]);
	}
}
