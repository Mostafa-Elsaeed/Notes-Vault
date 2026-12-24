using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.Plugins;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class PluginTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private const string Raw = "https://raw.githubusercontent.com";
	private const string Releases = "https://github.com";

	private void PublishDirectory(params object[] plugins)
	{
		PluginInstaller.ClearCache();
		factory.Web.Serve(PluginInstaller.DirectoryUrl, JsonSerializer.Serialize(plugins));
	}

	private void PublishRelease(string repo, string id, string version, bool desktopOnly = false, bool styles = true,
		string? manifestId = null)
	{
		var manifest = JsonSerializer.Serialize(new
		{
			id = manifestId ?? id, name = $"Plugin {id}", version, minAppVersion = "1.0.0", description = "Test plugin",
			author = "Tester", isDesktopOnly = desktopOnly,
		});
		factory.Web.Serve($"{Raw}/{repo}/HEAD/manifest.json", manifest);
		factory.Web.Serve($"{Releases}/{repo}/releases/download/{version}/manifest.json", manifest);
		factory.Web.Serve($"{Releases}/{repo}/releases/download/{version}/main.js", $"module.exports = class {{}}; // {id} {version}");
		if (styles)
		{
			factory.Web.Serve($"{Releases}/{repo}/releases/download/{version}/styles.css", $".{id} {{ color: red; }}");
		}
	}

	private static async Task<Guid> VaultAsync(HttpClient client)
	{
		var response = await client.PostAsJsonAsync("/api/vaults", new { name = $"Plugins {Guid.NewGuid():N}" });
		return (await response.Content.ReadFromJsonAsync<VaultDto>())!.Id;
	}

	private static async Task<string?> ReadAsync(HttpClient client, Guid vault, string path)
	{
		var response = await client.GetAsync($"/api/vaults/{vault}/files?path={Uri.EscapeDataString(path)}");
		return response.IsSuccessStatusCode ? (await response.Content.ReadFromJsonAsync<FileContentDto>())!.Content : null;
	}

	[Fact]
	public async Task Installs_a_plugin_from_its_GitHub_release_into_the_vault()
	{
		PublishDirectory(new { id = "word-tools", name = "Word tools", author = "Tester", description = "Counts", repo = "tester/word-tools" });
		PublishRelease("tester/word-tools", "word-tools", "1.2.0");
		var user = await factory.UserClientAsync();
		var vault = await VaultAsync(user);

		var directory = await user.GetFromJsonAsync<PluginDirectoryDto>("/api/plugins/directory");
		Assert.True(directory!.Enabled);
		Assert.Contains(directory.Plugins, p => p.Id == "word-tools" && p.Repo == "tester/word-tools");

		var response = await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "word-tools" });
		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
		var manifest = await response.Content.ReadFromJsonAsync<PluginManifest>();
		Assert.Equal("1.2.0", manifest!.Version);

		Assert.Contains("word-tools 1.2.0", await ReadAsync(user, vault, ".obsidian/plugins/word-tools/main.js"));
		Assert.Contains("\"version\":\"1.2.0\"", await ReadAsync(user, vault, ".obsidian/plugins/word-tools/manifest.json"));
		Assert.Contains("color: red", await ReadAsync(user, vault, ".obsidian/plugins/word-tools/styles.css"));

		// Updating installs the newer release over the old files.
		PublishRelease("tester/word-tools", "word-tools", "1.3.0", styles: false);
		(await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "word-tools" })).EnsureSuccessStatusCode();
		Assert.Contains("word-tools 1.3.0", await ReadAsync(user, vault, ".obsidian/plugins/word-tools/main.js"));
	}

	[Fact]
	public async Task Refuses_plugins_that_are_unknown_desktop_only_or_mislabelled()
	{
		PublishDirectory(
			new { id = "desk", name = "Desk", author = "A", description = "", repo = "a/desk" },
			new { id = "liar", name = "Liar", author = "A", description = "", repo = "a/liar" });
		PublishRelease("a/desk", "desk", "1.0.0", desktopOnly: true);
		PublishRelease("a/liar", "liar", "1.0.0", manifestId: "someone-else");
		var user = await factory.UserClientAsync();
		var vault = await VaultAsync(user);

		var unknown = await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "not-listed" });
		Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);

		var desktop = await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "desk" });
		Assert.Equal(HttpStatusCode.BadRequest, desktop.StatusCode);
		Assert.Contains("desktop", await desktop.Content.ReadAsStringAsync());

		var liar = await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "liar" });
		Assert.Equal(HttpStatusCode.BadRequest, liar.StatusCode);
		Assert.Null(await ReadAsync(user, vault, ".obsidian/plugins/liar/main.js"));
		Assert.Null(await ReadAsync(user, vault, ".obsidian/plugins/someone-else/main.js"));
	}

	[Fact]
	public async Task Only_installs_into_your_own_vaults()
	{
		PublishDirectory(new { id = "mine", name = "Mine", author = "A", description = "", repo = "a/mine" });
		PublishRelease("a/mine", "mine", "1.0.0");
		var owner = await factory.UserClientAsync();
		var other = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);

		var response = await other.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "mine" });
		Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
		Assert.Null(await ReadAsync(owner, vault, ".obsidian/plugins/mine/main.js"));
		Assert.Equal(HttpStatusCode.Unauthorized,
			(await factory.CreateClient().PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "mine" })).StatusCode);
	}

	[Fact]
	public async Task Admins_can_turn_community_plugins_off()
	{
		PublishDirectory(new { id = "off", name = "Off", author = "A", description = "", repo = "a/off" });
		PublishRelease("a/off", "off", "1.0.0");
		var admin = await factory.AdminClientAsync();
		var user = await factory.UserClientAsync();
		var vault = await VaultAsync(user);

		(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true, gitHubSyncEnabled = true, peerSyncEnabled = true, pluginsEnabled = false })).EnsureSuccessStatusCode();
		try
		{
			var directory = await user.GetFromJsonAsync<PluginDirectoryDto>("/api/plugins/directory");
			Assert.False(directory!.Enabled);
			Assert.Empty(directory.Plugins);
			var install = await user.PostAsJsonAsync($"/api/vaults/{vault}/plugins", new { id = "off" });
			Assert.Equal(HttpStatusCode.BadRequest, install.StatusCode);
			Assert.Contains("turned off", await install.Content.ReadAsStringAsync());
		}
		finally
		{
			(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true, gitHubSyncEnabled = true, peerSyncEnabled = true, pluginsEnabled = true })).EnsureSuccessStatusCode();
		}
	}
}
