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
}
