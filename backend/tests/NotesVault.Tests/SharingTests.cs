using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Sharing;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class SharingTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private static async Task<Guid> VaultAsync(HttpClient client) =>
		(await (await client.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;

	private static async Task WriteAsync(HttpClient client, Guid vault, string path, string content) =>
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();

	private static async Task UploadAsync(HttpClient client, Guid vault, string path, byte[] bytes) =>
		(await client.PutAsync($"/api/vaults/{vault}/raw?path={Uri.EscapeDataString(path)}", new ByteArrayContent(bytes)))
			.EnsureSuccessStatusCode();

	private static async Task<ShareDto> ShareAsync(HttpClient client, Guid vault, string path, string? password = null)
	{
		var response = await client.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path, password });
		response.EnsureSuccessStatusCode();
		return (await response.Content.ReadFromJsonAsync<ShareDto>())!;
	}

	private static async Task<PublicNoteDto> ReadAsync(HttpClient client, ShareDto share) =>
		(await client.GetFromJsonAsync<PublicNoteDto>($"/api/public/shares/{share.Token}"))!;

	private static async Task<HttpStatusCode> StatusAsync(HttpClient client, ShareDto share) =>
		(await client.GetAsync($"/api/public/shares/{share.Token}")).StatusCode;

	[Fact]
	public async Task A_shared_note_opens_without_signing_in_and_leaves_out_hidden_parts()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "Plans/Trip.md",
			"---\nsecret: 1\n---\n# Trip\n<!-- private `code` remark -->\n`<!-- shown -->`");
		var share = await ShareAsync(owner, vault, "plans/trip.md");
		Assert.Equal("Plans/Trip.md", share.Path);

		var response = await factory.CreateClient().GetAsync($"/api/public/shares/{share.Token}");
		Assert.Equal("no-store", response.Headers.CacheControl!.ToString());
		var note = (await response.Content.ReadFromJsonAsync<PublicNoteDto>())!;
		Assert.Equal("Trip", note.Title);
		Assert.Equal("# Trip\n\n`<!-- shown -->`", note.Content);
	}

	[Fact]
	public async Task Only_images_the_note_embeds_can_be_read()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await UploadAsync(owner, vault, "Files/pic.png", [1, 2, 3]);
		await UploadAsync(owner, vault, "Files/my pic.png", [4]);
		await UploadAsync(owner, vault, "private.png", [9]);
		await WriteAsync(owner, vault, "Other.md", "private text");
		await WriteAsync(owner, vault, "n.md",
			"![[pic.png|200]] ![x](Files/my%20pic.png) ![[Other]] [[private.png]] `![[private.png]]`");
		var share = await ShareAsync(owner, vault, "n.md");

		var visitor = factory.CreateClient();
		var note = await ReadAsync(visitor, share);
		Assert.Equal(["Files/my pic.png", "pic.png"], note.Images!.Keys.Order());
		var image = await visitor.GetAsync(note.Images["pic.png"]);
		Assert.Equal([1, 2, 3], await image.Content.ReadAsByteArrayAsync());
		Assert.Contains("sandbox", image.Headers.GetValues("Content-Security-Policy").Single());

		// The same address stops working once the note no longer shows the image.
		await WriteAsync(owner, vault, "n.md", "no images");
		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(note.Images["pic.png"])).StatusCode);
	}

	[Fact]
	public async Task A_password_locks_the_note_and_changing_it_locks_out_earlier_visitors()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await UploadAsync(owner, vault, "p.png", [1]);
		await WriteAsync(owner, vault, "n.md", "hidden ![[p.png]]");
		var open = await ShareAsync(owner, vault, "n.md");
		var imageUrl = (await ReadAsync(factory.CreateClient(), open)).Images!["p.png"];

		var share = await ShareAsync(owner, vault, "n.md", "open sesame");
		Assert.Equal(open.Token, share.Token);
		Assert.True(share.HasPassword);

		var visitor = factory.CreateClient();
		var locked = await ReadAsync(visitor, share);
		Assert.True(locked.Locked);
		Assert.Null(locked.Title);
		Assert.Null(locked.Content);
		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(imageUrl)).StatusCode);

		var unlock = $"/api/public/shares/{share.Token}/unlock";
		Assert.Equal(HttpStatusCode.Forbidden, (await visitor.PostAsJsonAsync(unlock, new { password = "wrong one" })).StatusCode);
		Assert.True((await ReadAsync(visitor, share)).Locked);
		Assert.Equal(HttpStatusCode.NoContent, (await visitor.PostAsJsonAsync(unlock, new { password = "open sesame" })).StatusCode);
		Assert.Equal("hidden ![[p.png]]", (await ReadAsync(visitor, share)).Content);
		Assert.Equal(HttpStatusCode.OK, (await visitor.GetAsync(imageUrl)).StatusCode);

		await ShareAsync(owner, vault, "n.md", "another password");
		Assert.True((await ReadAsync(visitor, share)).Locked);
	}

	[Fact]
	public async Task Password_guessing_is_slowed_down()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "n.md", "x");
		var share = await ShareAsync(owner, vault, "n.md", "open sesame");

		var visitor = factory.CreateClient();
		var statuses = new List<HttpStatusCode>();
		// Twice the limit plus one, so it is passed even when a new minute starts half-way.
		for (var i = 0; i < 2 * ShareEndpoints.UnlockAttemptsPerMinute + 1; i++)
		{
			statuses.Add((await visitor.PostAsJsonAsync($"/api/public/shares/{share.Token}/unlock", new { password = $"guess {i}" })).StatusCode);
		}

		Assert.Equal(HttpStatusCode.Forbidden, statuses[0]);
		Assert.Contains(HttpStatusCode.TooManyRequests, statuses);
	}

	[Fact]
	public async Task The_link_follows_a_rename_and_ends_when_removed_or_deleted()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		var visitor = factory.CreateClient();
		await WriteAsync(owner, vault, "a.md", "text");
		var share = await ShareAsync(owner, vault, "a.md");

		await owner.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from = "a.md", to = "Moved/b.md" });
		Assert.Equal("b", (await ReadAsync(visitor, share)).Title);
		Assert.Equal("Moved/b.md", Assert.Single((await owner.GetFromJsonAsync<List<ShareDto>>($"/api/vaults/{vault}/shares"))!).Path);

		(await owner.DeleteAsync($"/api/vaults/{vault}/shares?path=Moved/b.md")).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, share));

		var again = await ShareAsync(owner, vault, "Moved/b.md");
		Assert.NotEqual(share.Token, again.Token);
		(await owner.DeleteAsync($"/api/vaults/{vault}/entries?path=Moved")).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, again));
	}

	[Fact]
	public async Task Others_cannot_share_or_list_someones_notes_and_only_notes_can_be_shared()
	{
		var owner = await factory.UserClientAsync();
		var other = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "n.md", "x");
		await WriteAsync(owner, vault, ".obsidian/n.md", "x");
		await UploadAsync(owner, vault, "p.png", [1]);

		var url = $"/api/vaults/{vault}/shares";
		Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync(url, new { path = "n.md" })).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(url)).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"{url}?path=n.md")).StatusCode);
		Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync(url)).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new { path = "p.png" })).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new { path = ".obsidian/n.md" })).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(url, new { path = "n.md", password = "short" })).StatusCode);
	}

	[Fact]
	public async Task Links_stop_when_the_admin_turns_sharing_off_or_disables_the_owner()
	{
		using var server = new ApiFactory();
		var admin = await server.AdminClientAsync();
		var owner = await server.UserClientAsync("sharer@example.test");
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "n.md", "x");
		var share = await ShareAsync(owner, vault, "n.md");
		var visitor = server.CreateClient();
		Assert.Equal(HttpStatusCode.OK, await StatusAsync(visitor, share));

		(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true, sharingEnabled = false })).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, share));
		Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "n.md" })).StatusCode);
		(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true, sharingEnabled = true })).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.OK, await StatusAsync(visitor, share));

		var me = await owner.GetFromJsonAsync<Dictionary<string, object>>("/api/auth/me");
		(await admin.PatchAsJsonAsync($"/api/admin/users/{me!["id"]}", new { isDisabled = true })).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, share));
	}
}
