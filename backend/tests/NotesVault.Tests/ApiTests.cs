using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class ApiTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private Task<HttpClient> SignedInClientAsync() => factory.UserClientAsync();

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
	public async Task Vaults_keep_the_order_their_owner_gives_them()
	{
		var alice = await factory.UserClientAsync($"order-{Guid.NewGuid():N}@example.test");
		var bob = await factory.UserClientAsync($"order-{Guid.NewGuid():N}@example.test");
		var (a, b, c) = (await CreateVaultAsync(alice, "A"), await CreateVaultAsync(alice, "B"), await CreateVaultAsync(alice, "C"));
		var other = await CreateVaultAsync(bob, "Other");

		// Vaults of others and unknown ones are ignored, and those that are left out follow.
		var response = await alice.PutAsJsonAsync("/api/vaults/order", new { ids = new[] { c.Id, other.Id, Guid.NewGuid(), a.Id, c.Id } });
		Assert.Equal(["C", "A", "B"], (await response.Content.ReadFromJsonAsync<List<VaultDto>>())!.Select(v => v.Name));

		// A new vault comes last, whatever its name is.
		await CreateVaultAsync(alice, "0");
		Assert.Equal(["C", "A", "B", "0"], (await alice.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Select(v => v.Name));
		Assert.Equal(["Other"], (await bob.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Select(v => v.Name));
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

	[Fact]
	public async Task Search_reads_only_the_typed_text_of_whiteboards()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Plan.excalidraw", content = """{"type":"excalidraw","elements":[{"type":"text","text":"Water the\nplants","originalText":"Water the plants"},{"type":"text","text":"gone","isDeleted":true},{"type":"freedraw","points":[[0,0]]}]}""" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Broken.excalidraw", content = "not json: water the plants" });
		await client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "Water the plants.pdf.ink", content = "water the plants" });

		async Task<List<SearchHitDto>> Search(string q) =>
			(await client.GetFromJsonAsync<List<SearchHitDto>>($"/api/vaults/{vault.Id}/search?q={q}"))!;

		var hit = Assert.Single(await Search("WATER%20THE%20plants"));
		Assert.Equal(("Plan.excalidraw", "Water the plants"), (hit.Path, hit.Snippet));
		Assert.Empty(await Search("freedraw"));
		Assert.Empty(await Search("gone"));
		Assert.Null(Assert.Single(await Search("broken")).Snippet);
	}

	[Fact]
	public async Task Many_first_files_at_once_in_a_new_folder_are_all_saved()
	{
		var client = await SignedInClientAsync();
		var vault = await CreateVaultAsync(client);
		for (var round = 0; round < 5; round++)
		{
			var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(i =>
				client.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = $"New {round}/Inside/{i}.md", content = "x" })));
			Assert.All(answers, a => Assert.Equal(System.Net.HttpStatusCode.OK, a.StatusCode));
		}
	}
}
