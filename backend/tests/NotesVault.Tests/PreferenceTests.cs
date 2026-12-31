using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.Preferences;

namespace NotesVault.Tests;

public sealed class PreferenceTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private static Task<HttpResponseMessage> SetAsync(HttpClient client, string name, object? value) => client.PutAsJsonAsync($"/api/preferences/{name}", new { value });

	private static Task<Dictionary<string, JsonElement>?> GetAsync(HttpClient client) => client.GetFromJsonAsync<Dictionary<string, JsonElement>>("/api/preferences");

	[Fact]
	public async Task A_user_has_the_same_settings_on_every_device()
	{
		const string email = "devices@example.test";
		var computer = await server.UserClientAsync(email);
		var phone = await server.SignInAsync(email);
		Assert.Empty((await GetAsync(phone))!);

		(await SetAsync(computer, "shortcuts", new { open = new[] { "Alt+J" } })).EnsureSuccessStatusCode();
		(await SetAsync(computer, "chatPlace", "left")).EnsureSuccessStatusCode();
		(await SetAsync(phone, "chatPlace", null)).EnsureSuccessStatusCode();
		(await SetAsync(phone, "turnedOff", new[] { "habits" })).EnsureSuccessStatusCode();

		var found = (await GetAsync(computer))!;
		Assert.Equal("Alt+J", found["shortcuts"].GetProperty("open")[0].GetString());
		Assert.Equal("habits", found["turnedOff"][0].GetString());
		// Going back to the usual one is a choice, too, and not the same as never having chosen.
		Assert.Equal(JsonValueKind.Null, found["chatPlace"].ValueKind);
	}

	[Fact]
	public async Task Nobody_sees_the_settings_of_another_user()
	{
		(await SetAsync(await server.UserClientAsync(), "chatPlace", "left")).EnsureSuccessStatusCode();
		Assert.Empty((await GetAsync(await server.UserClientAsync()))!);
		Assert.Equal(HttpStatusCode.Unauthorized, (await server.CreateClient().GetAsync("/api/preferences")).StatusCode);
	}

	[Fact]
	public async Task Only_known_settings_of_a_sensible_size_are_kept()
	{
		var client = await server.UserClientAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await SetAsync(client, "theme", "dark")).StatusCode);
		Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await SetAsync(client, "ownIcons", new string('x', PreferenceEndpoints.MaxLength))).StatusCode);
	}

	[Fact]
	public async Task Two_devices_can_write_at_the_same_time()
	{
		var client = await server.UserClientAsync();
		var answers = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => SetAsync(client, "tools", i)));
		Assert.All(answers, a => Assert.Equal(HttpStatusCode.NoContent, a.StatusCode));
		Assert.Single((await GetAsync(client))!);
	}
}
