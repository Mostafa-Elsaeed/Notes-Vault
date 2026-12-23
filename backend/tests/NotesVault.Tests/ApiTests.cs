using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

/// <summary>Runs the real API, with real migrations, against a throw-away SQLite database.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
	private readonly string _dbPath = Path.Combine(Path.GetTempPath(), $"notesvault-test-{Guid.NewGuid():N}.db");

	protected override void ConfigureWebHost(IWebHostBuilder builder)
	{
		builder.UseSetting("Database:Provider", "Sqlite");
		builder.UseSetting("ConnectionStrings:Notes", $"Data Source={_dbPath};Pooling=False");
	}

	protected override void Dispose(bool disposing)
	{
		base.Dispose(disposing);
		File.Delete(_dbPath);
	}
}

public class ApiTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private async Task<HttpClient> SignedInClientAsync()
	{
		var client = factory.CreateClient();
		var email = $"user-{Guid.NewGuid():N}@example.test";
		const string password = "Sup3r-secret!";

		var register = await client.PostAsJsonAsync("/api/auth/register", new { email, password });
		Assert.Equal(HttpStatusCode.OK, register.StatusCode);
		var login = await client.PostAsJsonAsync("/api/auth/login?useCookies=true", new { email, password });
		Assert.Equal(HttpStatusCode.OK, login.StatusCode);
		return client;
	}

	private static async Task<VaultDto> CreateVaultAsync(HttpClient client, string name = "Main")
	{
		var response = await client.PostAsJsonAsync("/api/vaults", new { name });
		Assert.Equal(HttpStatusCode.Created, response.StatusCode);
		return (await response.Content.ReadFromJsonAsync<VaultDto>())!;
	}

	private static async Task<List<EntryStatDto>> EntriesAsync(HttpClient client, Guid vaultId) =>
		(await client.GetFromJsonAsync<List<EntryStatDto>>($"/api/vaults/{vaultId}/entries"))!;

	[Fact]
	public async Task Anonymous_requests_are_rejected()
	{
		var response = await factory.CreateClient().GetAsync("/api/vaults");
		Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
	}

	[Fact]
	public async Task Writing_a_nested_file_creates_its_folders_and_reads_back()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);

		var write = await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files",
			new { path = "Projects/Ideas/First.md", content = "# Hello [[World]]" });
		write.EnsureSuccessStatusCode();

		var entries = await EntriesAsync(client, vault.Id);
		Assert.Equal(["Projects", "Projects/Ideas", "Projects/Ideas/First.md"], entries.Select(e => e.Path));
		Assert.Equal(["folder", "folder", "file"], entries.Select(e => e.Kind));

		var file = await client.GetFromJsonAsync<FileContentDto>(
			$"/api/vaults/{vault.Id}/files?path={Uri.EscapeDataString("projects/ideas/first.md")}");
		Assert.Equal("# Hello [[World]]", file!.Content);
		Assert.Equal("Projects/Ideas/First.md", file.Path);
	}

	[Fact]
	public async Task Users_cannot_see_or_change_each_others_vaults()
	{
		var alice = await SignedInClientAsync();
		var bob = await SignedInClientAsync();
		var vault = await CreateVaultAsync(alice);
		(await alice.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "secret.md", content = "x" }))
			.EnsureSuccessStatusCode();

		Assert.Empty((await bob.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!);
		Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/vaults/{vault.Id}/entries")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound,
			(await bob.GetAsync($"/api/vaults/{vault.Id}/files?path=secret.md")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound,
			(await bob.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "x.md", content = "x" })).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await bob.DeleteAsync($"/api/vaults/{vault.Id}")).StatusCode);
	}

	[Fact]
	public async Task Path_traversal_is_rejected()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		var response = await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files",
			new { path = "../outside.md", content = "x" });
		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
	}

	[Fact]
	public async Task Renaming_a_folder_moves_everything_inside_it()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Old/a.md", content = "a" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Old/Sub/b.md", content = "b" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Older.md", content = "c" });

		var rename = await client.PostAsJsonAsync($"/api/vaults/{vault.Id}/rename", new { from = "Old", to = "Archive/New" });
		rename.EnsureSuccessStatusCode();

		var paths = (await EntriesAsync(client, vault.Id)).Select(e => e.Path).ToList();
		Assert.Equal(["Archive", "Archive/New", "Archive/New/a.md", "Archive/New/Sub", "Archive/New/Sub/b.md", "Older.md"],
			paths);
	}

	[Fact]
	public async Task A_folder_cannot_be_moved_into_itself()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PostAsJsonAsync($"/api/vaults/{vault.Id}/folders", new { path = "A" });
		var response = await client.PostAsJsonAsync($"/api/vaults/{vault.Id}/rename", new { from = "A", to = "A/B" });
		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
	}

	[Fact]
	public async Task Stale_writes_are_rejected_with_conflict()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		var first = await (await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files",
			new { path = "n.md", content = "one" })).Content.ReadFromJsonAsync<FileContentDto>();

		(await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files",
			new { path = "n.md", content = "two", expectedVersion = first!.Version })).EnsureSuccessStatusCode();

		var stale = await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files",
			new { path = "n.md", content = "three", expectedVersion = first.Version });
		Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
	}

	[Fact]
	public async Task Overwriting_keeps_a_revision_of_the_previous_content()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "n.md", content = "first draft" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "n.md", content = "second draft" });

		var revisions = await client.GetFromJsonAsync<List<RevisionDto>>($"/api/vaults/{vault.Id}/revisions?path=n.md");
		var revision = Assert.Single(revisions!);
		var content = await client.GetFromJsonAsync<RevisionContentDto>($"/api/vaults/{vault.Id}/revisions/{revision.Id}");
		Assert.Equal("first draft", content!.Content);
	}

	[Fact]
	public async Task Deleting_a_folder_deletes_its_contents()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "F/a.md", content = "a" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "keep.md", content = "k" });

		var delete = await client.DeleteAsync($"/api/vaults/{vault.Id}/entries?path=F");
		Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
		Assert.Equal(["keep.md"], (await EntriesAsync(client, vault.Id)).Select(e => e.Path));
	}

	[Fact]
	public async Task Raw_files_are_served_sandboxed()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		var upload = await client.PutAsync($"/api/vaults/{vault.Id}/raw?path=evil.html",
			new ByteArrayContent("<script>alert(1)</script>"u8.ToArray()));
		upload.EnsureSuccessStatusCode();

		var response = await client.GetAsync($"/api/vaults/{vault.Id}/raw?path=evil.html");
		Assert.Contains("sandbox", response.Headers.GetValues("Content-Security-Policy").Single());
		Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
	}

	[Fact]
	public async Task Search_finds_text_case_insensitively_and_skips_config()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "a.md", content = "The Quick fox" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = ".obsidian/app.json", content = "quick" });

		var hits = await client.GetFromJsonAsync<List<SearchHitDto>>($"/api/vaults/{vault.Id}/search?q=quick");
		var hit = Assert.Single(hits!);
		Assert.Equal("a.md", hit.Path);
	}
}
