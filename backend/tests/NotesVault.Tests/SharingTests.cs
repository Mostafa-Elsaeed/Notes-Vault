using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Sharing;
using NotesVault.Api.Vaults;
using NotesVault.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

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
	public async Task A_shared_folder_shows_what_is_in_it_and_nothing_else()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "Work/Client/Start.md",
			"---\nsecret: 1\n---\n[[Plan]] [[Sub/Deep|x]] [m](Sub/Deep.md) [[Private]] [[Twin]] ![[out.png]] ![[doc.pdf]] `[[Late]]` [w](https://a.example/Plan)");
		await WriteAsync(owner, vault, "Work/Client/Plan.md", "plan");
		await WriteAsync(owner, vault, "Work/Client/Sub/Deep.md", "deep [[Start]]");
		await WriteAsync(owner, vault, "Work/Client/Sub/Twin.md", "the shared one");
		await WriteAsync(owner, vault, "Twin.md", "the private one, which the link means");
		await WriteAsync(owner, vault, "Work/Client2/Other.md", "a folder with a similar name");
		await WriteAsync(owner, vault, "Work/Client/.hidden/h.md", "hidden");
		await WriteAsync(owner, vault, "Work/Client/doc.pdf.ink", "{}");
		await WriteAsync(owner, vault, "Private.md", "private");
		await UploadAsync(owner, vault, "Work/Client/doc.pdf", [5, 6]);
		await UploadAsync(owner, vault, "Files/out.png", [7]);
		await UploadAsync(owner, vault, "Files/private.png", [8]);
		var share = await ShareAsync(owner, vault, "work/client");
		Assert.True(share.IsFolder);
		Assert.True(Assert.Single((await owner.GetFromJsonAsync<List<ShareDto>>($"/api/vaults/{vault}/shares"))!).IsFolder);

		var visitor = factory.CreateClient();
		var folder = await ReadAsync(visitor, share);
		Assert.Equal("Client", folder.Title);
		Assert.Null(folder.Content);
		Assert.Equal(["Plan.md", "Start.md", "Sub/Deep.md", "Sub/Twin.md", "doc.pdf"], folder.Files!.Select(f => f.Path).Order(StringComparer.Ordinal));
		Guid Id(string path) => folder.Files!.Single(f => f.Path == path).Id;

		var url = $"/api/public/shares/{share.Token}";
		var start = (await visitor.GetFromJsonAsync<PublicNoteDto>($"{url}/notes/{Id("Start.md")}"))!;
		Assert.DoesNotContain("secret", start.Content);
		Assert.Equal(["Plan", "Sub/Deep", "Sub/Deep.md", "doc.pdf"], start.Links!.Keys.Order(StringComparer.Ordinal));
		Assert.Equal(Id("Sub/Deep.md"), start.Links["Sub/Deep"]);
		Assert.Equal([7], await visitor.GetByteArrayAsync(start.Images!["out.png"]));

		var file = await visitor.GetAsync($"{url}/files/{Id("doc.pdf")}");
		Assert.Equal([5, 6], await file.Content.ReadAsByteArrayAsync());
		Assert.Contains("sandbox", file.Headers.GetValues("Content-Security-Policy").Single());

		// Not the raw note, which has the hidden parts, and nothing from outside, even with its id.
		async Task NotFound(string address) => Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(address)).StatusCode);
		await NotFound($"{url}/files/{Id("Start.md")}");
		await NotFound($"{url}/notes/{Id("doc.pdf")}");
		foreach (var path in new[] { "", "Work/Client2", "Work/Client/.hidden", "Files" })
		{
			var ids = await IdsAsync(vault, path);
			Assert.NotEmpty(ids);
			foreach (var id in ids.Except(folder.Files!.Select(f => f.Id)))
			{
				await NotFound($"{url}/notes/{id}");
				await NotFound($"{url}/files/{id}");
				await NotFound($"{url}/images/{id}");
			}
		}

		var privateImage = (await IdsAsync(vault, "Files")).Single(id => !start.Images["out.png"].EndsWith(id.ToString()));
		await NotFound($"{url}/notes/{Id("Start.md")}/images/{privateImage}");

		// What is added later is shared, and what is moved away is not.
		await WriteAsync(owner, vault, "Work/Client/Late.md", "late");
		(await owner.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from = "Work/Client/Plan.md", to = "Plan.md" })).EnsureSuccessStatusCode();
		(await owner.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from = "Work/Client", to = "Done" })).EnsureSuccessStatusCode();
		var later = await ReadAsync(visitor, share);
		Assert.Equal("Done", later.Title);
		Assert.Contains(later.Files!, f => f.Path == "Late.md");
		await NotFound($"{url}/notes/{Id("Plan.md")}");
	}

	private async Task<List<Guid>> IdsAsync(Guid vault, string folder)
	{
		using var scope = factory.Services.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
		var prefix = folder.Length == 0 ? "" : folder.ToLowerInvariant() + "/";
		return await db.Entries.Where(e => e.VaultId == vault && e.Kind == EntryKind.File && e.PathKey.StartsWith(prefix)).Select(e => e.Id).ToListAsync();
	}

	[Fact]
	public async Task A_password_protects_everything_in_a_shared_folder()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "F/n.md", "hidden ![[p.png]]");
		await UploadAsync(owner, vault, "F/p.png", [1]);
		var open = await ReadAsync(factory.CreateClient(), await ShareAsync(owner, vault, "F"));
		var share = await ShareAsync(owner, vault, "F", "open sesame");
		var url = $"/api/public/shares/{share.Token}";
		var note = $"{url}/notes/{open.Files!.Single(f => f.Path == "n.md").Id}";
		var picture = open.Files!.Single(f => f.Path == "p.png").Id;

		var visitor = factory.CreateClient();
		var locked = await ReadAsync(visitor, share);
		Assert.True(locked.Locked);
		Assert.Null(locked.Title);
		Assert.Null(locked.Files);
		var lockedNote = (await visitor.GetFromJsonAsync<PublicNoteDto>(note))!;
		Assert.True(lockedNote.Locked);
		Assert.Null(lockedNote.Content);
		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync($"{url}/files/{picture}")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync($"{note}/images/{picture}")).StatusCode);

		(await visitor.PostAsJsonAsync($"{url}/unlock", new { password = "open sesame" })).EnsureSuccessStatusCode();
		Assert.Equal("hidden ![[p.png]]", (await visitor.GetFromJsonAsync<PublicNoteDto>(note))!.Content);
		Assert.Equal(HttpStatusCode.OK, (await visitor.GetAsync($"{url}/files/{picture}")).StatusCode);
	}

	[Fact]
	public async Task Locked_folders_stay_out_of_a_shared_folder_and_locking_ends_its_link()
	{
		var owner = await factory.UserClientAsync();
		var vault = await VaultAsync(owner);
		await WriteAsync(owner, vault, "F/n.md", "x");
		await WriteAsync(owner, vault, "F/Secret/s.md", "s");
		var share = await ShareAsync(owner, vault, "F");
		var inner = await ShareAsync(owner, vault, "F/Secret");
		var visitor = factory.CreateClient();
		Assert.Equal(2, (await ReadAsync(visitor, share)).Files!.Count);

		await WriteAsync(owner, vault, "F/Secret/.locked.json", "{}");
		Assert.Equal("n.md", Assert.Single((await ReadAsync(visitor, share)).Files!).Path);
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, inner));
		Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "F/Secret" })).StatusCode);

		// Nor does the link work again after the lock is removed.
		(await owner.DeleteAsync($"/api/vaults/{vault}/entries?path=F/Secret/.locked.json")).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.NotFound, await StatusAsync(visitor, inner));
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

	[Fact]
	public async Task Undoing_a_deletion_brings_back_versions_and_the_link_and_nothing_else_does()
	{
		var owner = await factory.UserClientAsync();
		var vault = (await (await owner.PostAsJsonAsync("/api/vaults", new { name = "Undo" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		async Task Write(string path, string content) => (await owner.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();
		async Task Delete(string path) => (await owner.DeleteAsync($"/api/vaults/{vault}/entries?path={path}")).EnsureSuccessStatusCode();
		Task<HttpResponseMessage> BringBack(HttpClient client, string path) => client.PostAsJsonAsync($"/api/vaults/{vault}/entries/bring-back", new { path });
		async Task<int> Versions() => (await owner.GetFromJsonAsync<List<RevisionDto>>($"/api/vaults/{vault}/revisions?path=a.md"))!.Count;

		await Write("a.md", "one");
		await Write("a.md", "two");
		var share = (await (await owner.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "a.md" })).Content.ReadFromJsonAsync<ShareDto>())!;
		async Task<HttpStatusCode> Visit() => (await factory.CreateClient().GetAsync($"/api/public/shares/{share.Token}")).StatusCode;
		Assert.Equal(HttpStatusCode.OK, await Visit());

		await Delete("a.md");
		Assert.Equal(HttpStatusCode.NotFound, await Visit());
		await Write("a.md", "a new one");
		Assert.Equal((HttpStatusCode.NotFound, 0), (await Visit(), await Versions()));

		// Nobody else can.
		Assert.Equal(HttpStatusCode.NotFound, (await BringBack(await factory.UserClientAsync(), "a.md")).StatusCode);
		(await BringBack(owner, "a.md")).EnsureSuccessStatusCode();
		Assert.Equal((HttpStatusCode.OK, 1), (await Visit(), await Versions()));

		// Once is enough, and a file that had nothing has nothing to bring back.
		(await BringBack(owner, "a.md")).EnsureSuccessStatusCode();
		Assert.Equal(1, await Versions());

		// A folder brings back what is in it.
		await Write("Dir/Deep/c.md", "one");
		await Write("Dir/Deep/c.md", "two");
		var ofFolder = (await (await owner.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "Dir" })).Content.ReadFromJsonAsync<ShareDto>())!;
		await Delete("Dir");
		await Write("Dir/Deep/c.md", "two");
		(await BringBack(owner, "Dir")).EnsureSuccessStatusCode();
		Assert.Single((await owner.GetFromJsonAsync<List<RevisionDto>>($"/api/vaults/{vault}/revisions?path=Dir/Deep/c.md"))!);
		Assert.Equal(HttpStatusCode.OK, (await factory.CreateClient().GetAsync($"/api/public/shares/{ofFolder.Token}")).StatusCode);

		// A folder that gets locked forgets it.
		await Write("In/b.md", "one");
		await owner.PutAsJsonAsync($"/api/vaults/{vault}/shares", new { path = "In/b.md" });
		await Delete("In/b.md");
		using (var scope = factory.Services.CreateScope())
		{
			var kept = scope.ServiceProvider.GetRequiredService<DeletedFiles>();
			var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
			Assert.True(await db.DeletedFiles.AnyAsync(d => d.VaultId == vault));
			await kept.PurgeAsync(default);
			Assert.True(await db.DeletedFiles.AnyAsync(d => d.VaultId == vault));
			await kept.ForgetInAsync(vault, "in/", default);
			Assert.False(await db.DeletedFiles.AnyAsync(d => d.VaultId == vault));
		}
	}
}
