using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Vaults;
using NotesVault.Api.Voice;

namespace NotesVault.Tests;

public sealed class FeatureTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private record Me(Dictionary<string, bool> Features);

	private static async Task<Dictionary<string, bool>> SetAsync(HttpClient admin, string id, bool on)
	{
		var response = await admin.PutAsJsonAsync($"/api/admin/features/{id}", new { on });
		response.EnsureSuccessStatusCode();
		return (await response.Content.ReadFromJsonAsync<Dictionary<string, bool>>())!;
	}

	private static async Task<Dictionary<string, bool>> SeenByAsync(HttpClient client) => (await client.GetFromJsonAsync<Me>("/api/auth/me"))!.Features;

	private static async Task<string> VaultAsync(HttpClient client) =>
		$"/api/vaults/{(await (await client.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id}";

	[Fact]
	public async Task Every_feature_starts_as_planned_and_can_be_turned_off_for_everyone()
	{
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		// What is for strangers has to be turned on.
		Feature[] forVisitors = [Features.Landing, Features.Demo];
		Assert.Equal(forVisitors.Select(f => f.Id), (await SeenByAsync(user)).Where(f => !f.Value).Select(f => f.Key));
		foreach (var feature in forVisitors)
		{
			await SetAsync(admin, feature.Id, true);
		}
		Assert.Equal(Features.All.Select(f => f.Id), (await SeenByAsync(user)).Keys);

		foreach (var feature in Features.All)
		{
			var after = await SetAsync(admin, feature.Id, false);
			Assert.Equal([feature.Id], after.Where(f => !f.Value).Select(f => f.Key));
			Assert.False((await SeenByAsync(user))[feature.Id]);
			Assert.All(await SetAsync(admin, feature.Id, true), f => Assert.True(f.Value, f.Key));
		}

		await SetAsync(admin, Features.Demo.Id, false);
	}

	[Fact]
	public async Task Only_the_admin_can_switch_and_only_what_exists()
	{
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		Assert.Equal(HttpStatusCode.Forbidden, (await user.PutAsJsonAsync("/api/admin/features/voice", new { on = false })).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync("/api/admin/features/nothing", new { on = false })).StatusCode);
	}

	[Theory]
	[InlineData("history", "/revisions?path=A.md")]
	[InlineData("handwritingSearch", "/handwriting")]
	[InlineData("live", "/changes")]
	public async Task The_server_refuses_what_is_off(string id, string url)
	{
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		(await user.PutAsJsonAsync($"{vault}/files", new { path = "A.md", content = "a" })).EnsureSuccessStatusCode();
		Task<HttpResponseMessage> GetAsync() => user.GetAsync(vault + url, HttpCompletionOption.ResponseHeadersRead);

		await SetAsync(admin, id, false);
		Assert.Equal(HttpStatusCode.Forbidden, (await GetAsync()).StatusCode);
		await SetAsync(admin, id, true);
		using var again = await GetAsync();
		Assert.Equal(HttpStatusCode.OK, again.StatusCode);
	}

	[Fact]
	public async Task The_chat_can_be_off_while_the_rest_of_ai_is_on()
	{
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		await SetAsync(admin, "chat", false);
		var chat = await user.PostAsJsonAsync("/api/ai/chat", new { messages = new[] { new { role = "user", text = "Hi" } } });
		Assert.Equal(HttpStatusCode.Forbidden, chat.StatusCode);
		Assert.Equal("personal", (await user.GetFromJsonAsync<AiStatusDto>("/api/ai"))!.Mode);
		await SetAsync(admin, "chat", true);
	}

	[Fact]
	public async Task Ai_comes_back_in_the_mode_it_had()
	{
		var admin = await server.AdminClientAsync();
		async Task<string> ModeAsync() => (await admin.GetFromJsonAsync<AiAdminDto>("/api/admin/ai"))!.Mode;
		async Task SaveAsync(string mode) =>
			(await admin.PutAsJsonAsync("/api/admin/ai", new { mode, allowCustomUrl = false })).EnsureSuccessStatusCode();

		await SaveAsync("shared");
		await SetAsync(admin, "ai", false);
		Assert.Equal("off", await ModeAsync());
		await SetAsync(admin, "ai", true);
		Assert.Equal("shared", await ModeAsync());

		// The same switch on the AI page.
		await SaveAsync("off");
		Assert.False((await SeenByAsync(admin))["ai"]);
		await SaveAsync("personal");
		Assert.True((await SeenByAsync(admin))["ai"]);
	}

	[Fact]
	public async Task The_old_switches_and_the_new_list_are_the_same()
	{
		var admin = await server.AdminClientAsync();
		await SetAsync(admin, "github", false);
		var settings = (await admin.GetFromJsonAsync<ServerSettingsDto>("/api/admin/settings"))!;
		Assert.False(settings.GitHubSyncEnabled);
		(await admin.PutAsJsonAsync("/api/admin/settings", settings with { GitHubSyncEnabled = true })).EnsureSuccessStatusCode();
		Assert.True((await SeenByAsync(admin))["github"]);

		await SetAsync(admin, "voice", false);
		Assert.False((await admin.GetFromJsonAsync<VoiceStatusDto>("/api/voice"))!.Enabled);
		await SetAsync(admin, "voice", true);
	}
}
