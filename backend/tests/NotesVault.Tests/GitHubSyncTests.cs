using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.GitHub;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class GitHubSyncTests
{
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	private static async Task<(HttpClient Client, Guid Vault)> VaultWithFilesAsync(ApiFactory factory,
		Dictionary<string, string> files)
	{
		var client = await factory.UserClientAsync();
		var vault = (await (await client.PostAsJsonAsync("/api/vaults", new { name = "Synced" })).Content
			.ReadFromJsonAsync<VaultDto>())!;
		foreach (var (path, content) in files)
		{
			(await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path, content })).EnsureSuccessStatusCode();
		}

		return (client, vault.Id);
	}

	private static async Task LinkAsync(HttpClient client, Guid vault)
	{
		var response = await client.PutAsJsonAsync($"/api/vaults/{vault}/github",
			new { repository = "https://github.com/octo/notes", token = FakeGitHub.Token, intervalMinutes = 0 });
		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
	}

	private static async Task<GitHubSyncResult> SyncAsync(HttpClient client, Guid vault)
	{
		var response = await client.PostAsync($"/api/vaults/{vault}/github/sync", null);
		Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
		return (await response.Content.ReadFromJsonAsync<GitHubSyncResult>(Json))!;
	}

	private static async Task<Dictionary<string, string>> LocalFilesAsync(HttpClient client, Guid vault)
	{
		var entries = await client.GetFromJsonAsync<List<EntryStatDto>>($"/api/vaults/{vault}/entries");
		var files = new Dictionary<string, string>();
		foreach (var entry in entries!.Where(e => e.Kind == "file"))
		{
			var bytes = await client.GetByteArrayAsync($"/api/vaults/{vault}/raw?path={Uri.EscapeDataString(entry.Path)}");
			files[entry.Path] = System.Text.Encoding.UTF8.GetString(bytes);
		}

		return files;
	}

	private static Task WriteAsync(HttpClient client, Guid vault, string path, string content) =>
		client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content });

	[Fact]
	public async Task Linking_checks_the_token_and_never_returns_it()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["a.md"] = "A" });

		var badToken = await client.PutAsJsonAsync($"/api/vaults/{vault}/github",
			new { repository = "octo/notes", token = "wrong" });
		Assert.Equal(HttpStatusCode.BadRequest, badToken.StatusCode);
		Assert.Contains("rejected the access token", await badToken.Content.ReadAsStringAsync());

		var badRepo = await client.PutAsJsonAsync($"/api/vaults/{vault}/github",
			new { repository = "octo/other", token = FakeGitHub.Token });
		Assert.Equal(HttpStatusCode.BadRequest, badRepo.StatusCode);

		factory.GitHub.CanPush = false;
		var readOnly = await client.PutAsJsonAsync($"/api/vaults/{vault}/github",
			new { repository = "octo/notes", token = FakeGitHub.Token });
		Assert.Contains("cannot push", await readOnly.Content.ReadAsStringAsync());
		factory.GitHub.CanPush = true;

		await LinkAsync(client, vault);
		var link = await client.GetStringAsync($"/api/vaults/{vault}/github");
		Assert.Contains("\"branch\":\"main\"", link);
		Assert.DoesNotContain(FakeGitHub.Token, link);

		// Another user cannot see or use the link.
		var other = await factory.UserClientAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/vaults/{vault}/github")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync($"/api/vaults/{vault}/github/sync", null)).StatusCode);
	}

	[Fact]
	public async Task First_sync_into_an_empty_repository_pushes_the_vault()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new()
		{
			["Welcome.md"] = "# Hi",
			["Projects/Plan.md"] = "- [ ] ship",
			[".obsidian/app.json"] = "{}",
		});
		var image = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0, 1, 2, 255 };
		await client.PutAsync($"/api/vaults/{vault}/raw?path=img/pic.png", new ByteArrayContent(image));
		await LinkAsync(client, vault);

		var result = await SyncAsync(client, vault);

		var remote = factory.GitHub.Files();
		Assert.Equal(["#Projects/Plan.md", ".obsidian/app.json", "Welcome.md", "img/pic.png"],
			remote.Keys.Select(k => k == "Projects/Plan.md" ? "#" + k : k).Order(StringComparer.Ordinal));
		Assert.Equal("- [ ] ship", remote["Projects/Plan.md"]);
		Assert.Equal(image, factory.GitHub.FileBytes("img/pic.png"));
		Assert.NotNull(result.CommitSha);

		var again = await SyncAsync(client, vault);
		Assert.Equal("Already up to date", again.Message);
	}

	[Fact]
	public async Task Changes_flow_both_ways()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new()
		{
			["a.md"] = "A1", ["b.md"] = "B1", ["old.md"] = "old", ["mine.md"] = "keep",
		});
		await LinkAsync(client, vault);
		await SyncAsync(client, vault);

		// Someone pushes from another device; meanwhile the vault changes too.
		factory.GitHub.Commit(new() { ["a.md"] = "A2", ["Inbox/new.md"] = "new note", ["old.md"] = null });
		await WriteAsync(client, vault, "b.md", "B2");
		await client.DeleteAsync($"/api/vaults/{vault}/entries?path=mine.md");

		var result = await SyncAsync(client, vault);
		Assert.Equal(2, result.Pulled);
		Assert.Equal(1, result.Pushed);
		Assert.Equal(1, result.DeletedLocally);
		Assert.Equal(1, result.DeletedOnGitHub);
		Assert.Equal(0, result.Conflicts);

		var local = await LocalFilesAsync(client, vault);
		Assert.Equal(new Dictionary<string, string> { ["a.md"] = "A2", ["b.md"] = "B2", ["Inbox/new.md"] = "new note" }, local);
		Assert.Equal(local, factory.GitHub.Files());
	}

	[Fact]
	public async Task Edits_on_both_sides_keep_both_versions()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["Notes/Idea.md"] = "base" });
		await LinkAsync(client, vault);
		await SyncAsync(client, vault);

		factory.GitHub.Commit(new() { ["Notes/Idea.md"] = "theirs" });
		await WriteAsync(client, vault, "Notes/Idea.md", "ours");

		var result = await SyncAsync(client, vault);
		Assert.Equal(1, result.Conflicts);

		var local = await LocalFilesAsync(client, vault);
		Assert.Equal("ours", local["Notes/Idea.md"]);
		var copy = Assert.Single(local.Keys, k => k.StartsWith("Notes/Idea (conflict "));
		Assert.Equal("theirs", local[copy]);
		Assert.Equal(local, factory.GitHub.Files());
	}

	[Fact]
	public async Task An_edit_wins_over_a_delete_on_the_other_side()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["edited-there.md"] = "1", ["edited-here.md"] = "1" });
		await LinkAsync(client, vault);
		await SyncAsync(client, vault);

		factory.GitHub.Commit(new() { ["edited-there.md"] = "2", ["edited-here.md"] = null });
		await client.DeleteAsync($"/api/vaults/{vault}/entries?path=edited-there.md");
		await WriteAsync(client, vault, "edited-here.md", "2");

		await SyncAsync(client, vault);
		var local = await LocalFilesAsync(client, vault);
		Assert.Equal(new Dictionary<string, string> { ["edited-there.md"] = "2", ["edited-here.md"] = "2" }, local);
		Assert.Equal(local, factory.GitHub.Files());
	}

	[Fact]
	public async Task A_push_racing_with_another_device_is_retried()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["a.md"] = "1" });
		await LinkAsync(client, vault);
		await SyncAsync(client, vault);

		await WriteAsync(client, vault, "a.md", "2");
		factory.GitHub.BeforeNextRefUpdate = () => factory.GitHub.Commit(new() { ["phone.md"] = "from my phone" });

		await SyncAsync(client, vault);
		var expected = new Dictionary<string, string> { ["a.md"] = "2", ["phone.md"] = "from my phone" };
		Assert.Equal(expected, await LocalFilesAsync(client, vault));
		Assert.Equal(expected, factory.GitHub.Files());
	}

	[Fact]
	public async Task The_admin_can_turn_github_sync_off()
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["a.md"] = "1" });
		await LinkAsync(client, vault);

		var admin = await factory.AdminClientAsync();
		(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true, gitHubSyncEnabled = false }))
			.EnsureSuccessStatusCode();

		var response = await client.PostAsync($"/api/vaults/{vault}/github/sync", null);
		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
		Assert.Contains("turned off", await response.Content.ReadAsStringAsync());
		Assert.Empty(factory.GitHub.Files());
	}

	[Theory]
	[InlineData("a.md")]
	[InlineData("new.md")]
	[InlineData("gone.md")]
	public async Task What_is_written_during_a_sync_is_not_lost(string path)
	{
		using var factory = new ApiFactory();
		var (client, vault) = await VaultWithFilesAsync(factory, new() { ["a.md"] = "A1", ["gone.md"] = "G1", ["z.md"] = "Z1" });
		await LinkAsync(client, vault);
		await SyncAsync(client, vault);

		factory.GitHub.Commit(new() { ["a.md"] = "A2", ["new.md"] = "N2", ["gone.md"] = null, ["z.md"] = "Z2" });
		factory.GitHub.BeforeNextBlob = () => WriteAsync(client, vault, path, "written meanwhile");
		await SyncAsync(client, vault);

		var local = await LocalFilesAsync(client, vault);
		Assert.Equal("written meanwhile", local[path]);
		Assert.Equal("Z2", local["z.md"]);
		if (path != "gone.md")
		{
			// What came from GitHub is beside it.
			Assert.Contains(local, f => f.Key.Contains("(conflict") && f.Value == (path == "a.md" ? "A2" : "N2"));
		}

		await SyncAsync(client, vault);
		Assert.Equal("written meanwhile", factory.GitHub.Files()[path]);
	}
}
