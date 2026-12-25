using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Tests;

public class LockedFolderTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private const string Marker = "Private/.locked.json";
	private static readonly string Secret = "nvlock1:" + Convert.ToBase64String(new byte[60]);
	private static readonly byte[] SecretBytes = [.. "NVLOCK1\0"u8, .. new byte[60]];

	private static async Task<Guid> VaultAsync(HttpClient client) =>
		(await (await client.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;

	private static Task<HttpResponseMessage> WriteAsync(HttpClient client, Guid vault, string path, string content, int? expectedVersion = null) =>
		client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content, expectedVersion });

	private static Task<HttpResponseMessage> UploadAsync(HttpClient client, Guid vault, string path, byte[] bytes) =>
		client.PutAsync($"/api/vaults/{vault}/raw?path={Uri.EscapeDataString(path)}", new ByteArrayContent(bytes));

	private static Task<HttpResponseMessage> RenameAsync(HttpClient client, Guid vault, string from, string to) =>
		client.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from, to });

	private static Task<HttpResponseMessage> DeleteAsync(HttpClient client, Guid vault, string path) =>
		client.DeleteAsync($"/api/vaults/{vault}/entries?path={Uri.EscapeDataString(path)}");

	private static void Ok(HttpResponseMessage response) => Assert.True(response.IsSuccessStatusCode, response.StatusCode.ToString());

	private static void Refused(HttpResponseMessage response) => Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

	[Fact]
	public async Task Only_encrypted_files_can_be_written_to_a_locked_folder()
	{
		var client = await factory.UserClientAsync();
		var vault = await VaultAsync(client);
		Ok(await WriteAsync(client, vault, Marker, "{}", 0));
		Assert.Equal(HttpStatusCode.Conflict, (await WriteAsync(client, vault, Marker, "{ }", 0)).StatusCode);

		Refused(await WriteAsync(client, vault, "private/Sub/a.md", "readable"));
		Refused(await WriteAsync(client, vault, "Private/a.md", "nvlock1:not really"));
		Refused(await UploadAsync(client, vault, "Private/a.png", [1, 2, 3]));
		Ok(await WriteAsync(client, vault, "Private/Sub/a.md", Secret));
		Ok(await UploadAsync(client, vault, "Private/a.png", SecretBytes));
		Ok(await WriteAsync(client, vault, "Private 2/a.md", "readable"));

		// Only one level of locks.
		Refused(await WriteAsync(client, vault, "Private/Sub/.locked.json", "{}"));
		Ok(await WriteAsync(client, vault, "Outer/Inner/.locked.json", "{}"));
		Refused(await WriteAsync(client, vault, "Outer/.locked.json", "{}"));
	}

	[Fact]
	public async Task Encrypting_a_note_deletes_its_readable_versions_and_public_link()
	{
		var client = await factory.UserClientAsync();
		var vault = await VaultAsync(client);
		Ok(await WriteAsync(client, vault, "Private/a.md", "first words"));
		Ok(await WriteAsync(client, vault, "Private/a.md", "second words"));
		Ok(await client.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "Private/a.md" }));
		Ok(await WriteAsync(client, vault, Marker, "{}"));
		Ok(await WriteAsync(client, vault, "Private/a.md", Secret));

		var revisions = $"/api/vaults/{vault}/revisions?path=Private/a.md";
		Assert.Empty((await client.GetFromJsonAsync<List<RevisionDto>>(revisions))!);
		Assert.Equal("[]", await client.GetStringAsync($"/api/vaults/{vault}/shares"));
		Refused(await client.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "Private/a.md" }));

		// Versions made while it is locked are kept, and are encrypted, too.
		Ok(await WriteAsync(client, vault, "Private/a.md", Secret + "AAAA"));
		Assert.Single((await client.GetFromJsonAsync<List<RevisionDto>>(revisions))!);

		// Not in the database file either.
		using var scope = factory.Services.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
		await db.Database.ExecuteSqlRawAsync("PRAGMA wal_checkpoint(TRUNCATE)");
		var file = await File.ReadAllBytesAsync(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(db.Database.GetConnectionString()).DataSource);
		Assert.Equal(-1, file.AsSpan().IndexOf("first words"u8));
		Assert.Equal(-1, file.AsSpan().IndexOf("second words"u8));
	}

	[Fact]
	public async Task Locked_folders_are_not_searched()
	{
		var client = await factory.UserClientAsync();
		var vault = await VaultAsync(client);
		Ok(await WriteAsync(client, vault, Marker, "{}"));
		Ok(await WriteAsync(client, vault, "Private/AAAA plan.md", Secret));
		Ok(await WriteAsync(client, vault, "Private/AAAA.excalidraw", Secret));
		Ok(await WriteAsync(client, vault, "Open.md", "AAAA"));
		var hits = await client.GetFromJsonAsync<List<SearchHitDto>>($"/api/vaults/{vault}/search?q=aaaa");
		Assert.Equal(["Open.md"], hits!.Select(h => h.Path));
	}

	[Fact]
	public async Task Files_do_not_cross_the_border_and_the_key_cannot_be_lost()
	{
		var client = await factory.UserClientAsync();
		var vault = await VaultAsync(client);
		Ok(await WriteAsync(client, vault, Marker, "{}"));
		Ok(await WriteAsync(client, vault, "Private/a.md", Secret));
		Ok(await WriteAsync(client, vault, "Open.md", "text"));
		Refused(await RenameAsync(client, vault, "Open.md", "Private/Open.md"));
		Refused(await RenameAsync(client, vault, "Private/a.md", "a.md"));
		Refused(await RenameAsync(client, vault, Marker, "Private/x.json"));
		Ok(await RenameAsync(client, vault, "Private/a.md", "Private/Sub/b.md"));
		Ok(await RenameAsync(client, vault, "Private", "Mine"));
		Refused(await WriteAsync(client, vault, "Mine/c.md", "readable"));

		Assert.Equal(HttpStatusCode.Conflict, (await DeleteAsync(client, vault, "Mine/.locked.json")).StatusCode);
		Ok(await WriteAsync(client, vault, "Mine/.locked.json", """{"removing":true}"""));
		Assert.Equal(HttpStatusCode.Conflict, (await DeleteAsync(client, vault, "Mine/.locked.json")).StatusCode);
		Ok(await WriteAsync(client, vault, "Mine/Sub/b.md", "readable again"));
		Ok(await DeleteAsync(client, vault, "Mine/.locked.json"));
		Ok(await RenameAsync(client, vault, "Mine/Sub/b.md", "b.md"));
	}
}
