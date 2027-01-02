using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class TaskSyncTests : IDisposable
{
	private const string Address = "https://notes.example";
	private readonly ApiFactory _server = new();
	private FakeCalendars Remote => _server.Providers;

	public TaskSyncTests()
	{
		Remote.Calendars = [new JsonObject { ["id"] = "me@example.test", ["summary"] = "Me", ["primary"] = true, ["accessRole"] = "owner" }];
	}

	public void Dispose() => _server.Dispose();

	private record SyncResult(int Added, int Changed, int Removed, int Unchanged, bool NeedsSignIn, string? Problem);

	private async Task<HttpClient> ConnectedAsync()
	{
		var admin = await _server.AdminClientAsync();
		(await admin.PutAsJsonAsync("/api/admin/calendars/google", new { clientId = "app-id", secret = FakeCalendars.Secret })).EnsureSuccessStatusCode();
		var user = await _server.UserClientAsync();
		var page = (await (await user.PostAsJsonAsync("/api/calendars/accounts/connect", new { provider = "google", address = Address })).Content.ReadFromJsonAsync<SignInPageDto>())!;
		var state = QueryHelpers.ParseQuery(new Uri(page.Url).Query)["state"].ToString();
		(await user.PostAsJsonAsync("/api/calendars/accounts/finish", new { state, code = "the-code" })).EnsureSuccessStatusCode();
		return user;
	}

	private static async Task<Guid> VaultAsync(HttpClient user)
	{
		var vault = await (await user.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>();
		return vault!.Id;
	}

	private static Task WriteAsync(HttpClient user, Guid vault, string path, string content) =>
		user.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content });

	private static async Task<string[]> PathsAsync(HttpClient user, Guid vault) =>
		[.. (await user.GetFromJsonAsync<List<EntryStatDto>>($"/api/vaults/{vault}/entries"))!.Select(e => e.Path)];

	private static async Task<string?> ReadAsync(HttpClient user, Guid vault, string path)
	{
		var response = await user.GetAsync($"/api/vaults/{vault}/files?path={Uri.EscapeDataString(path)}");
		return response.IsSuccessStatusCode ? (await response.Content.ReadFromJsonAsync<FileContentDto>())!.Content : null;
	}

	/// <summary>The list a vault's tasks go into at Google is named after the vault.</summary>
	private string ListId(Guid vault) => Remote.TaskListId("Quanta — Main")!;

	private static async Task<SyncResult> SyncAsync(HttpClient user, Guid vault) =>
		(await (await user.PostAsJsonAsync("/api/calendars/tasks/sync", new { vaultId = vault })).Content.ReadFromJsonAsync<SyncResult>())!;

	private record ImportedDto(string PathKey, string Provider);

	private static async Task<List<ImportedDto>> ImportedAsync(HttpClient user, Guid vault) =>
		(await user.GetFromJsonAsync<List<ImportedDto>>($"/api/calendars/tasks/imported?vault={vault}"))!;

	[Fact]
	public async Task A_dated_task_is_put_into_google_and_a_second_sync_changes_nothing()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Buy milk.md", "Buy milk @Date:2027-01-03");

		var first = await SyncAsync(user, vault);
		Assert.Equal(1, first.Added);
		Assert.Equal("Buy milk", Remote.Sent!["title"]!.GetValue<string>());
		Assert.StartsWith("2027-01-03", Remote.Sent!["due"]!.GetValue<string>());
		Assert.Contains(Remote.Asked, a => a.StartsWith("POST tasks.googleapis.com"));

		var again = await SyncAsync(user, vault);
		Assert.Equal(0, again.Added);
		Assert.Equal(1, again.Unchanged);
	}

	[Fact]
	public async Task The_title_is_the_note_name_when_the_first_line_is_only_fields()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		// A real task note keeps its title in the file name; the first line holds only the fields.
		await WriteAsync(user, vault, "Tasks/Inbox/test Quanta To Google.md", "%Status:Todo, @Date:2027-01-04, ~List:Inbox");

		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Added);
		Assert.Equal("test Quanta To Google", Remote.Sent!["title"]!.GetValue<string>());
	}

	[Fact]
	public async Task A_task_with_a_time_is_not_put_into_google_tasks_yet()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Call.md", "Call the bank @Date:2027-01-03, @Time:9:00am");

		var result = await SyncAsync(user, vault);
		Assert.Equal(0, result.Added);
	}

	[Fact]
	public async Task Tasks_in_a_hidden_folder_are_synced()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		// Many vaults keep tasks in a hidden ".tasks" folder.
		await WriteAsync(user, vault, ".obsidian/quanta-lists.json", """{"folder":".tasks"}""");
		await WriteAsync(user, vault, ".tasks/Inbox/Buy milk.md", "Buy milk @Date:2027-01-03");

		Assert.Equal(1, (await SyncAsync(user, vault)).Added);
	}

	[Fact]
	public async Task A_task_with_no_date_is_not_put_into_google()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Someday.md", "Someday maybe !Priority:Low");

		Assert.Equal(0, (await SyncAsync(user, vault)).Added);
	}

	[Fact]
	public async Task Finishing_a_task_changes_it_at_google()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Buy milk.md", "Buy milk @Date:2027-01-03");
		await SyncAsync(user, vault);

		await WriteAsync(user, vault, "Tasks/Inbox/Buy milk.md", "Buy milk %Status:Done @Date:2027-01-03");
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Changed);
		Assert.Equal("completed", Remote.Sent!["status"]!.GetValue<string>());
		Assert.Contains(Remote.Asked, a => a.StartsWith("PATCH tasks.googleapis.com"));
	}

	[Fact]
	public async Task Taking_the_date_away_removes_the_task_from_google()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Buy milk.md", "Buy milk @Date:2027-01-03");
		await SyncAsync(user, vault);

		await WriteAsync(user, vault, "Tasks/Inbox/Buy milk.md", "Buy milk");
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Removed);
		Assert.Contains(Remote.Asked, a => a.StartsWith("DELETE tasks.googleapis.com"));
	}

	[Fact]
	public async Task A_task_made_in_google_becomes_a_note_in_quanta()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await SyncAsync(user, vault); // Makes the vault's Google list.
		Remote.GiveTask(ListId(vault), "Walk the dog", "2027-01-05");

		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Added);
		Assert.Contains(await PathsAsync(user, vault), p => p.EndsWith("Walk the dog.md"));
	}

	[Fact]
	public async Task A_google_task_deleted_at_google_is_removed_from_quanta()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await SyncAsync(user, vault);
		var id = Remote.GiveTask(ListId(vault), "Call the plumber", "2027-01-05");
		await SyncAsync(user, vault);

		Remote.DropTask(ListId(vault), id);
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Removed);
		Assert.DoesNotContain(await PathsAsync(user, vault), p => p.EndsWith("Call the plumber.md"));
	}

	[Fact]
	public async Task A_quanta_task_deleted_at_google_comes_back_and_stays_in_quanta()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await WriteAsync(user, vault, "Tasks/Inbox/Pay rent.md", "Pay rent @Date:2027-01-05");
		await SyncAsync(user, vault);
		var id = Remote.TasksIn(ListId(vault)).Single()["id"]!.GetValue<string>();

		Remote.DropTask(ListId(vault), id);
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Changed);
		// The note is still in Quanta, and the task is back at Google.
		Assert.NotNull(await ReadAsync(user, vault, "Tasks/Inbox/Pay rent.md"));
		Assert.Single(Remote.TasksIn(ListId(vault)));
	}

	[Fact]
	public async Task Finishing_a_google_task_marks_the_note_done()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		await SyncAsync(user, vault);
		Remote.GiveTask(ListId(vault), "Send the form", "2027-01-05");
		await SyncAsync(user, vault);

		Remote.TasksIn(ListId(vault)).Single()["status"] = "completed";
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Changed);
		var note = await ReadAsync(user, vault, "Tasks/Inbox/Send the form.md");
		Assert.Contains("%Status:Done", note);
	}

	[Fact]
	public async Task A_task_added_to_the_default_list_in_google_is_imported()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		// People add tasks to their main Google Tasks list, not to the vault's own list.
		Remote.GiveTask(GoogleTasks.DefaultList, "Test from Google", "2027-01-21");

		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Added);
		Assert.Contains(await PathsAsync(user, vault), p => p.EndsWith("Test from Google.md"));
	}

	[Fact]
	public async Task A_task_made_in_google_is_marked_as_from_google_and_the_vaults_own_is_not()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		Remote.GiveTask(GoogleTasks.DefaultList, "From Google", "2027-01-21");
		await WriteAsync(user, vault, "Tasks/Inbox/My own task.md", "%Status:Todo, @Date:05/01/2027");
		await SyncAsync(user, vault);

		var imported = await ImportedAsync(user, vault);
		var one = Assert.Single(imported);
		Assert.Equal("google", one.Provider);
		Assert.EndsWith("from google.md", one.PathKey);
	}

	[Fact]
	public async Task One_person_cannot_see_which_of_another_persons_tasks_came_from_google()
	{
		var owner = await ConnectedAsync();
		var vault = await VaultAsync(owner);
		Remote.GiveTask(GoogleTasks.DefaultList, "From Google", "2027-01-21");
		await SyncAsync(owner, vault);

		var other = await _server.UserClientAsync();
		var response = await other.GetAsync($"/api/calendars/tasks/imported?vault={vault}");
		Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
	}

	[Fact]
	public async Task A_google_task_changed_in_quanta_is_put_back_from_google()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		Remote.GiveTask(GoogleTasks.DefaultList, "From Google", "2027-01-21");
		await SyncAsync(user, vault);
		var path = (await PathsAsync(user, vault)).Single(p => p.EndsWith("From Google.md"));

		// Mark it done in Quanta — but Google owns it, so the change is undone on the next sync.
		await WriteAsync(user, vault, path, "%Status:Done, @Date:21/01/2027, ~List:Inbox");
		var result = await SyncAsync(user, vault);
		Assert.Equal(1, result.Changed);
		Assert.Contains("%Status:Todo", await ReadAsync(user, vault, path));
		Assert.Equal("needsAction", (string?)Remote.TasksIn(GoogleTasks.DefaultList).Single()["status"]);
	}

	[Fact]
	public async Task A_google_task_deleted_in_quanta_comes_back()
	{
		var user = await ConnectedAsync();
		var vault = await VaultAsync(user);
		Remote.GiveTask(GoogleTasks.DefaultList, "Keep me", "2027-01-21");
		await SyncAsync(user, vault);
		var path = (await PathsAsync(user, vault)).Single(p => p.EndsWith("Keep me.md"));

		// Delete the note in Quanta — Google owns it, so it returns on the next sync and stays at Google.
		(await user.DeleteAsync($"/api/vaults/{vault}/entries?path={Uri.EscapeDataString(path)}")).EnsureSuccessStatusCode();
		await SyncAsync(user, vault);
		Assert.Contains(await PathsAsync(user, vault), p => p.EndsWith("Keep me.md"));
		Assert.Single(Remote.TasksIn(GoogleTasks.DefaultList));
	}

	[Fact]
	public async Task Without_a_google_account_the_sync_asks_to_connect_one()
	{
		var user = await _server.UserClientAsync();
		var vault = await VaultAsync(user);
		var response = await user.PostAsJsonAsync("/api/calendars/tasks/sync", new { vaultId = vault });
		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
	}
}
