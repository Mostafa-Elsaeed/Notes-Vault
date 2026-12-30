using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class ExportTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private static async Task<Guid> VaultAsync(HttpClient client, string name) =>
		(await (await client.PostAsJsonAsync("/api/vaults", new { name })).Content.ReadFromJsonAsync<VaultDto>())!.Id;

	private static async Task WriteAsync(HttpClient client, Guid vault, string path, string content) =>
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();

	private static async Task<Dictionary<string, byte[]>> UnzipAsync(HttpResponseMessage answer)
	{
		answer.EnsureSuccessStatusCode();
		using var zip = new ZipArchive(await answer.Content.ReadAsStreamAsync());
		var files = new Dictionary<string, byte[]>();
		foreach (var entry in zip.Entries)
		{
			using var buffer = new MemoryStream();
			await using var stream = await entry.OpenAsync();
			await stream.CopyToAsync(buffer);
			files.Add(entry.FullName, buffer.ToArray());
		}

		return files;
	}

	[Fact]
	public async Task All_vaults_are_one_zip_with_a_folder_for_each()
	{
		var client = await factory.UserClientAsync();
		var home = await VaultAsync(client, "Home");
		var work = await VaultAsync(client, "Work");
		await VaultAsync(client, "Empty");
		await WriteAsync(client, home, "Größe/مرحبا.md", "# Hello\nمرحبا");
		await WriteAsync(client, home, ".obsidian/quanta-icons.json", "{}");
		await WriteAsync(client, work, "Plan.md", "Work");
		byte[] picture = [137, 80, 78, 71, 0, 255];
		(await client.PutAsync($"/api/vaults/{work}/raw?path=pic.png", new ByteArrayContent(picture))).EnsureSuccessStatusCode();
		(await client.PostAsJsonAsync($"/api/vaults/{work}/folders", new { path = "Nothing in it" })).EnsureSuccessStatusCode();

		var answer = await client.GetAsync("/api/vaults/export");
		Assert.Equal("application/zip", answer.Content.Headers.ContentType!.MediaType);
		Assert.EndsWith(".zip", answer.Content.Headers.ContentDisposition!.FileNameStar ?? answer.Content.Headers.ContentDisposition.FileName!.Trim('"'));
		var files = await UnzipAsync(answer);
		Assert.Equal("# Hello\nمرحبا"u8.ToArray(), files["Home/Größe/مرحبا.md"]);
		Assert.Equal("Work"u8.ToArray(), files["Work/Plan.md"]);
		Assert.Equal(picture, files["Work/pic.png"]);
		Assert.Contains("Home/.obsidian/quanta-icons.json", files.Keys);
		Assert.Contains("Work/Nothing in it/", files.Keys);
		Assert.Contains("Empty/", files.Keys);

		var one = await UnzipAsync(await client.GetAsync($"/api/vaults/export?vaultId={work}"));
		Assert.All(one.Keys, name => Assert.StartsWith("Work/", name));
	}

	[Fact]
	public async Task Nobody_gets_the_vaults_of_others()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner, "Mine");
		await WriteAsync(owner, vault, "secret.md", "secret");

		var other = await factory.UserClientAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/vaults/export?vaultId={vault}")).StatusCode);
		Assert.DoesNotContain(await UnzipAsync(await other.GetAsync("/api/vaults/export")), f => f.Key.Contains("secret"));
		Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/vaults/export")).StatusCode);
	}

	[Fact]
	public void Names_of_vaults_become_folders_that_every_system_accepts()
	{
		var taken = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
		var names = new[] { "Notes", "notes", "a/b:c", "..", " Trips. " };
		Assert.Equal(["Notes", "notes 2", "a-b-c", "Vault", "Trips"], names.Select(n => VaultExport.FolderName(n, taken)));
	}

	[Fact]
	public async Task Some_vaults_can_be_chosen_and_the_file_says_that_it_is_from_here()
	{
		var client = await factory.UserClientAsync();
		var a = await VaultAsync(client, "A");
		var b = await VaultAsync(client, "B");
		await VaultAsync(client, "C");
		var answer = await client.GetAsync($"/api/vaults/export?vaultId={a}&vaultId={b}");
		using var zip = new ZipArchive(await answer.Content.ReadAsStreamAsync());
		Assert.Equal(["A/", "B/"], zip.Entries.Select(e => e.FullName).Order());
		Assert.Equal(VaultExport.Comment, zip.Comment);
	}

	[Fact]
	public async Task An_imported_file_keeps_its_date_and_does_not_replace_one_that_was_made_since()
	{
		var client = await factory.UserClientAsync();
		var vault = await VaultAsync(client, "Dates");
		const long then = 1_600_000_000_000;
		var text = await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path = "a.md", content = "a", expectedVersion = 0, modified = then });
		Assert.Equal(then, (await text.Content.ReadFromJsonAsync<FileContentDto>())!.Mtime);
		var picture = await client.PutAsync($"/api/vaults/{vault}/raw?path=a.png&expectedVersion=0&modified={then}", new ByteArrayContent([1, 0]));
		Assert.Equal(then, (await picture.Content.ReadFromJsonAsync<EntryStatDto>())!.Mtime);

		Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path = "a.md", content = "b", expectedVersion = 0 })).StatusCode);
		Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsync($"/api/vaults/{vault}/raw?path=a.png&expectedVersion=0", new ByteArrayContent([2, 0]))).StatusCode);
		// Without a version, a picture is replaced as before, and an old date is only for new files.
		var again = await client.PutAsync($"/api/vaults/{vault}/raw?path=a.png&modified={then}", new ByteArrayContent([3, 0]));
		Assert.NotEqual(then, (await again.Content.ReadFromJsonAsync<EntryStatDto>())!.Mtime);
	}
}
