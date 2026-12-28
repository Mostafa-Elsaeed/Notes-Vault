using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Admin;
using NotesVault.Api.Peers;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Tests;

/// <summary>
/// One-way sync between two real servers. The server with the key runs the sync, whichever way the changes go, so
/// everything is tested with the receiving server at either end of the link.
/// </summary>
public abstract class OneWaySyncTests(bool receiverRunsTheSync) : IAsyncLifetime
{
	private readonly ApiFactory _main = new();
	private readonly ApiFactory _backup = new();
	private HttpClient _adminMain = null!;
	private HttpClient _adminBackup = null!;
	private Guid _mainLink, _backupLink;

	private ApiFactory Runner => receiverRunsTheSync ? _backup : _main;
	private Guid RunnerLink => receiverRunsTheSync ? _backupLink : _mainLink;

	public async Task InitializeAsync()
	{
		Runner.PeerHandler = () => (receiverRunsTheSync ? _main : _backup).Server.CreateHandler();
		_adminMain = await _main.AdminClientAsync();
		_adminBackup = await _backup.AdminClientAsync();
		var (issuer, runner) = receiverRunsTheSync ? (_adminMain, _adminBackup) : (_adminBackup, _adminMain);
		var key = (await (await issuer.PostAsJsonAsync("/api/admin/peers/keys", new { name = "Other" })).Content.ReadFromJsonAsync<CreatedKeyDto>())!;
		var connect = await runner.PostAsJsonAsync("/api/admin/peers/connect", new { url = "http://other.test", key = key.Key, intervalMinutes = 0 });
		var link = (await connect.Content.ReadFromJsonAsync<PeerLinkDto>())!;
		(_mainLink, _backupLink) = receiverRunsTheSync ? (key.Link.Id, link.Id) : (link.Id, key.Link.Id);
	}

	public Task DisposeAsync()
	{
		_main.Dispose();
		_backup.Dispose();
		return Task.CompletedTask;
	}

	[Fact]
	public async Task Changes_go_one_way_and_what_is_deleted_there_is_kept()
	{
		var (main, backup, vault) = await LinkedUserAsync(("Keep.md", "one"), ("Gone.md", "precious"), ("Folder/Deep.md", "deep"));
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();
		Assert.Equal("send", (await LinkAsync(_adminMain)).Flow);
		Assert.Equal(new LocalChanges(0, 0, 0, []), await ChangesAsync(), Same);

		// Nothing that happens on the backup reaches the main server.
		await Write(backup, vault, "Only here.md", "local");
		await Write(backup, vault, "Keep.md", "changed on the backup");
		await backup.DeleteAsync(EntryUrl(vault, "Folder/Deep.md"));
		await SyncAsync();
		await SyncAsync();
		Assert.Equal(["Folder/Deep.md", "Gone.md", "Keep.md"], await Files(main, vault));
		Assert.Equal("one", await Read(main, vault, "Keep.md"));
		Assert.Equal("changed on the backup", await Read(backup, vault, "Keep.md"));
		var changes = await ChangesAsync();
		Assert.Equal((1, 1, 1), (changes.Added, changes.Changed, changes.Deleted));
		Assert.Empty(changes.Paths); // they belong to another user than the admin who looks

		// What happens on the main server does arrive, and its version of a note gets the name.
		await Write(main, vault, "Keep.md", "two");
		await Write(main, vault, "New.md", "new");
		await main.DeleteAsync(EntryUrl(vault, "Gone.md"));
		Assert.Equal(1, (await SyncAsync()).Conflicts);
		Assert.Equal("two", await Read(backup, vault, "Keep.md"));
		Assert.Equal("new", await Read(backup, vault, "New.md"));
		Assert.Null(await Read(backup, vault, "Gone.md"));
		var copy = Assert.Single(await Files(backup, vault), f => f.StartsWith("Keep (conflict", StringComparison.Ordinal));
		Assert.Equal("changed on the backup", await Read(backup, vault, copy));
		Assert.DoesNotContain(await Files(main, vault), f => f.Contains("conflict"));

		// The deleted note can be put back, by its owner only.
		var kept = Assert.Single(await KeptAsync(backup));
		Assert.Equal(("Gone.md", "deleted"), (kept.Path, kept.Reason));
		Assert.Equal(HttpStatusCode.NotFound, (await _adminBackup.PostAsync($"/api/kept/{kept.Id}/restore", null)).StatusCode);
		(await backup.PostAsync($"/api/kept/{kept.Id}/restore", null)).EnsureSuccessStatusCode();
		Assert.Equal("precious", await Read(backup, vault, "Gone.md"));
		Assert.Empty(await KeptAsync(backup));
	}

	[Fact]
	public async Task The_order_of_the_vaults_follows_the_main_server_but_a_name_given_on_the_backup_stays()
	{
		var (main, backup, vault) = await LinkedUserAsync(("Note.md", "x"));
		var second = (await (await main.PostAsJsonAsync("/api/vaults", new { name = "Second" })).Content.ReadFromJsonAsync<VaultDto>())!;
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();

		await backup.PatchAsJsonAsync($"/api/vaults/{vault}", new { name = "Mine" });
		foreach (var ids in new[] { new[] { second.Id, vault }, [vault, second.Id] })
		{
			await main.PutAsJsonAsync("/api/vaults/order", new { ids });
			await SyncAsync();
			var there = (await backup.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!;
			Assert.Equal(ids, there.Select(v => v.Id));
			Assert.Equal("Mine", there.Single(v => v.Id == vault).Name);
		}
	}

	[Fact]
	public async Task Reverting_makes_the_backup_the_same_again_and_keeps_what_it_removes()
	{
		var (main, backup, vault) = await LinkedUserAsync(("A.md", "a"), ("B.md", "b"), ("Dir/C.md", "c"), ("Dir/D.md", "d"));
		await FlowAsync(_adminMain, _mainLink, "send");
		await SyncAsync();

		await Write(backup, vault, "A.md", "edited");
		await backup.DeleteAsync(EntryUrl(vault, "B.md"));
		await Move(backup, vault, "Dir", "Moved");
		await Write(backup, vault, "Extra/New.md", "extra");
		await backup.PatchAsJsonAsync($"/api/vaults/{vault}", new { name = "Renamed" });
		var own = (await (await backup.PostAsJsonAsync("/api/vaults", new { name = "Only on the backup" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		await Write(backup, own, "Mine.md", "mine");
		await SyncAsync();
		Assert.Equal("edited", await Read(backup, vault, "A.md"));

		var result = await SyncAsync(revert: true);
		Assert.True(result.Reverted && result.Warnings.Count == 0, string.Join("; ", result.Warnings));
		Assert.Equal(await Tree(main, vault), await Tree(backup, vault));
		Assert.Equal(("a", "b", "c"), (await Read(backup, vault, "A.md"), await Read(backup, vault, "B.md"), await Read(backup, vault, "Dir/C.md")));
		Assert.Equal(await NamesAsync(main), (await NamesAsync(backup)).Where(n => n != "Only on the backup"));
		Assert.Equal("mine", await Read(backup, own, "Mine.md")); // a vault that the main server does not have is left alone
		Assert.Equal(["A.md", "Extra/New.md"], (await KeptAsync(backup)).Select(k => k.Path).Order());
		Assert.All(await KeptAsync(backup), k => Assert.Equal("reverted", k.Reason));
		Assert.Equal(new LocalChanges(0, 0, 0, []), await ChangesAsync(), Same);
	}

	[Fact]
	public async Task Folders_are_sent_before_what_is_in_them_so_a_renamed_one_leaves_nothing_behind()
	{
		var notes = Enumerable.Range(0, 12).Select(n => ($"Top/Dir{n}/Sub/Note.md", "x")).ToArray();
		var (main, backup, vault) = await LinkedUserAsync(notes);
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();
		await Move(main, vault, "Top", "Renamed"); // everything in it gets the same time stamp
		await InDbAsync(_main, async db =>
		{
			var seen = new HashSet<string>();
			foreach (var item in (await new PeerFeed(db).ReadAsync(PeerTable.Entries, 0, null, default)).Items.Where(i => i.VaultId == vault))
			{
				Assert.True(VaultPath.Parent(item.Path!) is not { } parent || seen.Contains(parent), $"{item.Path} came before its folder");
				seen.Add(item.Path!);
			}
		});
		await SyncAsync();
		Assert.Equal(await Tree(main, vault), await Tree(backup, vault));

		await Move(backup, vault, "Renamed", "Moved here");
		await SyncAsync(revert: true);
		Assert.Equal(await Tree(main, vault), await Tree(backup, vault));
	}

	[Fact]
	public async Task Deleted_vaults_and_accounts_are_kept_for_a_while_too()
	{
		var (main, backup, vault) = await LinkedUserAsync(("One.md", "1"), ("Dir/Two.md", "2"));
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();

		await main.PostAsJsonAsync("/api/vaults", new { name = "Another" });
		await main.DeleteAsync($"/api/vaults/{vault}");
		await SyncAsync();
		Assert.DoesNotContain("Notes", await NamesAsync(backup));
		foreach (var kept in await KeptAsync(backup))
		{
			(await backup.PostAsync($"/api/kept/{kept.Id}/restore", null)).EnsureSuccessStatusCode();
		}

		var again = (await backup.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Single(v => v.Name == "Notes").Id;
		Assert.Equal(["Dir/Two.md", "One.md"], await Files(backup, again));

		// An account: it cannot sign in any more, and goes with its vaults after 30 days.
		var email = _email;
		var id = await UserIdAsync(_main, email);
		(await _adminMain.DeleteAsync($"/api/admin/users/{id}")).EnsureSuccessStatusCode();
		await SyncAsync();
		await Assert.ThrowsAsync<InvalidOperationException>(() => _backup.SignInAsync(email));
		await PurgeAsync();
		Assert.NotNull(await UserIdAsync(_backup, email));
		await InDbAsync(_backup, db => db.Users.Where(u => u.Email == email).ExecuteUpdateAsync(s => s.SetProperty(u => u.DeleteAfter, DateTime.UtcNow.AddMinutes(-1))));
		await PurgeAsync();
		Assert.Null(await UserIdAsync(_backup, email));
		Assert.Equal(0, (await ChangesAsync()).Deleted);
	}

	[Fact]
	public async Task Kept_files_go_after_a_month_and_when_their_folder_is_locked()
	{
		var (main, backup, vault) = await LinkedUserAsync(("Old.md", "old"), ("Private/Secret.md", "readable"), ("Private/Rest.md", "rest"));
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();
		await main.DeleteAsync(EntryUrl(vault, "Old.md"));
		await main.DeleteAsync(EntryUrl(vault, "Private/Secret.md"));
		await SyncAsync();
		Assert.Equal(2, (await KeptAsync(backup)).Count);

		await Write(main, vault, "Private/.locked.json", "{}");
		await SyncAsync();
		Assert.Equal("Old.md", Assert.Single(await KeptAsync(backup)).Path);

		await PurgeAsync();
		Assert.Single(await KeptAsync(backup));
		await InDbAsync(_backup, db => db.KeptFiles.ExecuteUpdateAsync(s => s.SetProperty(k => k.KeptAt, DateTime.UtcNow.AddDays(-31))));
		await PurgeAsync();
		Assert.Empty(await KeptAsync(backup));
	}

	[Fact]
	public async Task The_sending_server_refuses_changes_by_itself()
	{
		var (main, backup, vault) = await LinkedUserAsync(("Note.md", "main"));
		await Write(backup, vault, "Note.md", "from the backup");
		await FlowAsync(_adminMain, _mainLink, "send"); // the backup has not heard of it yet
		await SyncAsync();
		Assert.Equal("main", await Read(main, vault, "Note.md"));
		Assert.Equal("receive", (await LinkAsync(_adminBackup)).Flow);
		Assert.Equal("from the backup", await Read(backup, vault, "Note.md"));
		Assert.Equal(1, (await ChangesAsync()).Changed);

		// Even a server that ignores the direction gets nowhere.
		if (receiverRunsTheSync)
		{
			var key = (await (await _adminMain.PostAsJsonAsync("/api/admin/peers/keys", new { name = "Rogue" })).Content.ReadFromJsonAsync<CreatedKeyDto>())!;
			await FlowAsync(_adminMain, key.Link.Id, "send");
			var rogue = _main.CreateClient();
			rogue.DefaultRequestHeaders.Authorization = new("Bearer", key.Key);
			var push = await rogue.PostAsJsonAsync("/api/peer/apply", new { items = Array.Empty<object>() });
			Assert.Equal(HttpStatusCode.Conflict, push.StatusCode);
		}

		// Both ways again: what was changed on the backup now goes to the main server.
		await FlowAsync(_adminBackup, _backupLink, "both");
		await SyncAsync();
		Assert.Equal("from the backup", await Read(main, vault, "Note.md"));
		Assert.Equal(HttpStatusCode.BadRequest, (await _adminBackup.PostAsync($"/api/admin/peers/{_backupLink}/revert", null)).StatusCode);
	}

	[Fact]
	public async Task Names_that_are_taken_on_the_backup_are_freed_for_the_main_server()
	{
		var (main, backup, vault) = await LinkedUserAsync(("Note.md", "x"));
		await FlowAsync(_adminBackup, _backupLink, "receive");
		await SyncAsync();
		await Write(backup, vault, "Same.md", "backup");
		await Write(backup, vault, "Plan", "a file without an extension");
		await Write(main, vault, "Same.md", "main");
		await Write(main, vault, "Plan/Step.md", "in a folder");
		var result = await SyncAsync();
		Assert.Empty(result.Warnings);
		Assert.Equal("main", await Read(backup, vault, "Same.md"));
		Assert.Equal("backup", await Read(backup, vault, "Same (2).md"));
		Assert.Equal("in a folder", await Read(backup, vault, "Plan/Step.md"));
		Assert.Equal("a file without an extension", await Read(backup, vault, "Plan (2)"));

		// A folder that is renamed there leaves behind what is only here.
		await Write(backup, vault, "Plan/Mine.md", "mine");
		await Move(main, vault, "Plan", "Project");
		await SyncAsync();
		Assert.Equal("in a folder", await Read(backup, vault, "Project/Step.md"));
		Assert.Equal("mine", await Read(backup, vault, "Plan/Mine.md"));
		Assert.Contains("Plan", await Tree(backup, vault));
	}

	// ---------- helpers ----------

	private string _email = "";

	/// <summary>A user with a vault that is already the same on both servers, synced both ways.</summary>
	private async Task<(HttpClient Main, HttpClient Backup, Guid Vault)> LinkedUserAsync(params (string Path, string Text)[] notes)
	{
		_email = $"kim-{Guid.NewGuid():N}@example.test";
		var main = await _main.UserClientAsync(_email);
		var vault = (await (await main.PostAsJsonAsync("/api/vaults", new { name = "Notes" })).Content.ReadFromJsonAsync<VaultDto>())!.Id;
		foreach (var (path, text) in notes)
		{
			await Write(main, vault, path, text);
		}

		await SyncAsync();
		return (main, await _backup.SignInAsync(_email), vault);
	}

	private async Task<PeerSyncResult> SyncAsync(bool revert = false)
	{
		await using var scope = Runner.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<PeerSyncService>().SyncAsync(RunnerLink, default, revert: revert);
	}

	private static async Task FlowAsync(HttpClient admin, Guid link, string flow) =>
		(await admin.PatchAsJsonAsync($"/api/admin/peers/{link}", new { flow })).EnsureSuccessStatusCode();

	private static async Task<PeerLinkDto> LinkAsync(HttpClient admin) =>
		(await admin.GetFromJsonAsync<PeerOverviewDto>("/api/admin/peers"))!.Links.First();

	private async Task<LocalChanges> ChangesAsync() => (await LinkAsync(_adminBackup)).LocalChanges!;

	private static bool Same(LocalChanges a, LocalChanges b) =>
		(a.Added, a.Changed, a.Deleted) == (b.Added, b.Changed, b.Deleted) && a.Paths.SequenceEqual(b.Paths);

	private static async Task<List<KeptFileDto>> KeptAsync(HttpClient client) => (await client.GetFromJsonAsync<List<KeptFileDto>>("/api/kept"))!;

	private static async Task<List<string>> NamesAsync(HttpClient client) =>
		(await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Select(v => v.Name).Order().ToList();

	private static async Task Write(HttpClient client, Guid vault, string path, string content) =>
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();

	private static async Task Move(HttpClient client, Guid vault, string from, string to) =>
		(await client.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from, to })).EnsureSuccessStatusCode();

	private static string FileUrl(Guid vault, string path) => $"/api/vaults/{vault}/files?path={Uri.EscapeDataString(path)}";

	private static string EntryUrl(Guid vault, string path) => $"/api/vaults/{vault}/entries?path={Uri.EscapeDataString(path)}";

	private static async Task<string?> Read(HttpClient client, Guid vault, string path)
	{
		var response = await client.GetAsync(FileUrl(vault, path));
		return response.IsSuccessStatusCode ? (await response.Content.ReadFromJsonAsync<FileContentDto>())!.Content : null;
	}

	private static async Task<List<string>> Tree(HttpClient client, Guid vault) =>
		(await client.GetFromJsonAsync<List<EntryStatDto>>($"/api/vaults/{vault}/entries"))!.Select(e => e.Path).Order(StringComparer.Ordinal).ToList();

	private static async Task<List<string>> Files(HttpClient client, Guid vault) =>
		(await Tree(client, vault)).Where(p => p.EndsWith(".md", StringComparison.Ordinal)).ToList();

	private async Task PurgeAsync()
	{
		await using var scope = _backup.Services.CreateAsyncScope();
		await scope.ServiceProvider.GetRequiredService<KeptFileService>().PurgeAsync(default);
	}

	private static async Task InDbAsync(ApiFactory server, Func<NotesDbContext, Task> action)
	{
		await using var scope = server.Services.CreateAsyncScope();
		await action(scope.ServiceProvider.GetRequiredService<NotesDbContext>());
	}

	private static async Task<Guid?> UserIdAsync(ApiFactory server, string email)
	{
		Guid? id = null;
		await InDbAsync(server, async db => id = await db.Users.Where(u => u.Email == email).Select(u => (Guid?)u.Id).FirstOrDefaultAsync());
		return id;
	}
}

public sealed class OneWaySyncWhereTheBackupHasTheKeyTests() : OneWaySyncTests(true);

public sealed class OneWaySyncWhereTheMainServerHasTheKeyTests() : OneWaySyncTests(false);
