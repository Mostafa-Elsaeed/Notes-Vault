using System.Net;
using System.Net.Http.Json;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using NotesVault.Api.Mcp;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

/// <summary>Drives the MCP server with the official client, as an AI app would.</summary>
public sealed class McpTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private sealed record Setup(HttpClient User, Guid Vault, string Key, Guid KeyId)
	{
		public string Files => $"/api/vaults/{Vault}/files";
		public string Suggestions => $"/api/vaults/{Vault}/suggestions";

		public async Task WriteAsync(string path, string content) =>
			(await User.PutAsJsonAsync(Files, new { path, content })).EnsureSuccessStatusCode();

		public async Task<string> ReadAsync(string path) =>
			(await User.GetFromJsonAsync<FileContentDto>($"{Files}?path={Uri.EscapeDataString(path)}"))!.Content;

		public async Task<SuggestionReviewDto> ReviewAsync() =>
			(await User.GetFromJsonAsync<SuggestionReviewDto>($"{Suggestions}/{(await ListAsync()).Single().Id}"))!;

		public async Task<List<SuggestionDto>> ListAsync() => (await User.GetFromJsonAsync<List<SuggestionDto>>(Suggestions))!;

		public Task<HttpResponseMessage> AcceptAsync(SuggestionReviewDto r) =>
			User.PostAsJsonAsync($"{Suggestions}/{r.Id}/accept", new { version = r.Version });
	}

	private async Task<Setup> SetUpAsync(bool canSuggest = true)
	{
		var user = await server.UserClientAsync();
		var vault = (await (await user.PostAsJsonAsync("/api/vaults", new { name = "Mine" })).Content.ReadFromJsonAsync<VaultDto>())!;
		var response = await user.PostAsJsonAsync("/api/mcp-keys", new { name = "Claude", vaultId = vault.Id, canSuggest });
		response.EnsureSuccessStatusCode();
		var created = (await response.Content.ReadFromJsonAsync<CreatedMcpKeyDto>())!;
		return new Setup(user, vault.Id, created.Key, created.Info.Id);
	}

	private Task<McpClient> ConnectAsync(string key, string header = "Authorization", string prefix = "Bearer ")
	{
		var http = server.CreateClient();
		return McpClient.CreateAsync(new HttpClientTransport(new HttpClientTransportOptions
		{
			Endpoint = new Uri(http.BaseAddress!, "/api/mcp"),
			AdditionalHeaders = new Dictionary<string, string> { [header] = prefix + key },
			TransportMode = HttpTransportMode.StreamableHttp,
		}, http, ownsHttpClient: true));
	}

	private static async Task<(string Text, bool Failed)> CallAsync(McpClient app, string tool, object arguments)
	{
		var values = arguments.GetType().GetProperties().ToDictionary(p => p.Name, p => p.GetValue(arguments));
		var result = await app.CallToolAsync(tool, values);
		return (string.Concat(result.Content.OfType<TextContentBlock>().Select(b => b.Text)), result.IsError == true);
	}

	[Fact]
	public async Task Locked_folders_do_not_exist_for_apps()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Private/Diary.md", "Dear diary");
		await mine.WriteAsync("Open.md", "Hello");
		await mine.WriteAsync("Private/.locked.json", "{}");

		await using var app = await ConnectAsync(mine.Key);
		Assert.Equal("Open.md", (await CallAsync(app, "list_notes", new { })).Text);
		Assert.Equal("No notes found.", (await CallAsync(app, "search_notes", new { query = "diary" })).Text);
		Assert.True((await CallAsync(app, "read_note", new { path = "Private/Diary.md" })).Failed);
		Assert.True((await CallAsync(app, "suggest_addition", new { path = "Private/Diary.md", text = "x" })).Failed);
		Assert.True((await CallAsync(app, "suggest_note", new { path = "Private/New.md", content = "x" })).Failed);
	}

	[Fact]
	public async Task An_app_can_find_and_read_notes_of_its_vault_only()
	{
		var mine = await SetUpAsync();
		var other = await SetUpAsync();
		await mine.WriteAsync("Projects/Trip.md", "Fly to Cairo");
		await mine.WriteAsync("Empty.md", "");
		await mine.WriteAsync(".obsidian/plugins/x/data.json", "Cairo-secret");
		await mine.WriteAsync(".trash/Old.md", "Cairo-secret");
		await other.WriteAsync("Theirs.md", "Cairo too");

		await using var app = await ConnectAsync(mine.Key);
		Assert.Contains("suggest_edit", (await app.ListToolsAsync()).Select(t => t.Name));
		var hits = (await CallAsync(app, "search_notes", new { query = "cairo" })).Text;
		Assert.Contains("Projects/Trip.md", hits);
		Assert.DoesNotContain("Theirs", hits);
		Assert.DoesNotContain("secret", hits);

		Assert.Equal("Empty.md\nProjects/Trip.md", (await CallAsync(app, "list_notes", new { })).Text);
		Assert.Equal("Projects/Trip.md", (await CallAsync(app, "list_notes", new { folder = "projects/" })).Text);
		Assert.Equal("Fly to Cairo", (await CallAsync(app, "read_note", new { path = "projects/trip.md" })).Text);

		foreach (var path in new[] { "Theirs.md", ".trash/Old.md", ".obsidian/plugins/x/data.json", "../x.md" })
		{
			var (text, failed) = await CallAsync(app, "read_note", new { path });
			Assert.True(failed, path);
			Assert.DoesNotContain("secret", text);
		}
	}

	[Fact]
	public async Task Long_notes_are_read_in_parts_without_losing_anything()
	{
		var mine = await SetUpAsync();
		var note = string.Concat(Enumerable.Range(0, 20_000).Select(i => $"{i} "));
		await mine.WriteAsync("Long.md", note);
		await using var app = await ConnectAsync(mine.Key);
		var read = "";
		for (var i = 0; i < 10 && read.Length < note.Length; i++)
		{
			var part = (await CallAsync(app, "read_note", new { path = "Long.md", offset = read.Length })).Text;
			read += part[..part.LastIndexOf("\n\n[", StringComparison.Ordinal)];
		}

		Assert.Equal(note, read);
	}

	[Fact]
	public async Task A_suggested_edit_changes_the_note_only_when_the_user_accepts_it()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Note.md", "one\r\ntwo\r\nthree");
		await using (var app = await ConnectAsync(mine.Key))
		{
			var (text, failed) = await CallAsync(app, "suggest_edit", new { path = "note.md", old_text = "one\ntwo", new_text = "1\n2", reason = "Digits" });
			Assert.False(failed, text);
		}

		Assert.Equal("one\r\ntwo\r\nthree", await mine.ReadAsync("Note.md"));
		var listed = Assert.Single(await mine.ListAsync());
		Assert.Equal(("Note.md", false, "Digits", "Claude"), (listed.Path, listed.IsNew, listed.Reason, listed.App));

		// Another part of the note may change meanwhile, but what the user reviewed must be what is saved.
		var stale = await mine.ReviewAsync();
		await mine.WriteAsync("Note.md", "one\r\ntwo\r\nTHREE");
		Assert.Equal(HttpStatusCode.Conflict, (await mine.AcceptAsync(stale)).StatusCode);
		var review = await mine.ReviewAsync();
		Assert.Equal("1\r\n2\r\nTHREE", review.After);
		(await mine.AcceptAsync(review)).EnsureSuccessStatusCode();
		Assert.Equal("1\r\n2\r\nTHREE", await mine.ReadAsync("Note.md"));
		Assert.Empty(await mine.ListAsync());
		Assert.Equal(HttpStatusCode.NotFound, (await mine.AcceptAsync(review)).StatusCode);

		var revisions = await mine.User.GetFromJsonAsync<List<RevisionDto>>($"/api/vaults/{mine.Vault}/revisions?path=Note.md");
		var newest = await mine.User.GetFromJsonAsync<RevisionContentDto>($"/api/vaults/{mine.Vault}/revisions/{revisions![0].Id}");
		Assert.Equal("one\r\ntwo\r\nTHREE", newest!.Content);
	}

	[Fact]
	public async Task A_suggestion_whose_text_is_gone_can_only_be_rejected()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Note.md", "old");
		await using var app = await ConnectAsync(mine.Key);
		await CallAsync(app, "suggest_edit", new { path = "Note.md", old_text = "old", new_text = "new" });
		await mine.WriteAsync("Note.md", "different");
		var review = await mine.ReviewAsync();
		Assert.Null(review.After);
		Assert.NotNull(review.Problem);
		Assert.Equal(HttpStatusCode.Conflict, (await mine.AcceptAsync(review)).StatusCode);

		var stranger = await server.UserClientAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await stranger.DeleteAsync($"{mine.Suggestions}/{review.Id}")).StatusCode);
		(await mine.User.DeleteAsync($"{mine.Suggestions}/{review.Id}")).EnsureSuccessStatusCode();
		Assert.Empty(await mine.ListAsync());
		Assert.Equal("different", await mine.ReadAsync("Note.md"));
	}

	[Fact]
	public async Task Additions_and_new_notes_wait_for_the_user_too()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Log.md", "first");
		await using var app = await ConnectAsync(mine.Key);
		await CallAsync(app, "suggest_addition", new { path = "Log.md", text = "second" });
		(await mine.AcceptAsync(await mine.ReviewAsync())).EnsureSuccessStatusCode();
		Assert.Equal("first\n\nsecond", await mine.ReadAsync("Log.md"));

		await CallAsync(app, "suggest_note", new { path = "New/Idea.md", content = "# Idea" });
		Assert.Equal(HttpStatusCode.NotFound, (await mine.User.GetAsync($"{mine.Files}?path=New/Idea.md")).StatusCode);
		var review = await mine.ReviewAsync();
		await mine.WriteAsync("New/Idea.md", "the user was faster");
		Assert.Equal(HttpStatusCode.Conflict, (await mine.AcceptAsync(review)).StatusCode);
		(await mine.User.DeleteAsync($"/api/vaults/{mine.Vault}/entries?path=New/Idea.md")).EnsureSuccessStatusCode();
		(await mine.AcceptAsync(review)).EnsureSuccessStatusCode();
		Assert.Equal("# Idea", await mine.ReadAsync("New/Idea.md"));
	}

	[Fact]
	public async Task Unclear_or_unsafe_suggestions_are_refused_with_an_explanation()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Note.md", "aa aa");
		await using var app = await ConnectAsync(mine.Key);
		Assert.Contains("more than once", (await CallAsync(app, "suggest_edit", new { path = "Note.md", old_text = "aa", new_text = "b" })).Text);
		Assert.Contains("not in the note", (await CallAsync(app, "suggest_edit", new { path = "Note.md", old_text = "zz", new_text = "b" })).Text);
		Assert.Contains("already exists", (await CallAsync(app, "suggest_note", new { path = "Note.md", content = "b" })).Text);
		Assert.True((await CallAsync(app, "suggest_note", new { path = ".obsidian/plugins/x/main.js", content = "evil" })).Failed);
		Assert.True((await CallAsync(app, "suggest_note", new { path = ".obsidian/x.md", content = "evil" })).Failed);
		Assert.Empty(await mine.ListAsync());
	}

	[Fact]
	public async Task An_app_sees_the_tasks_and_habits_but_not_those_that_are_done_hidden_or_locked()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync("Tasks/Home.md", "- [ ] [[Call Omar]]");
		await mine.WriteAsync("Tasks/Home/Call Omar.md", "!Priority:High, %Status:Todo, @Date:05/01/2027 #family\n\nAbout the car");
		await mine.WriteAsync("Tasks/Home/Old.md", "%Status:Done");
		await mine.WriteAsync("Tasks/Secret/Gift.md", "%Status:Todo");
		await mine.WriteAsync("Tasks/Secret/.locked.json", "{}");
		await mine.WriteAsync("Routines/Gym days/Run.md", "---\ndone: [2026-12-28]\n---\n@Repeat:every monday");
		await mine.WriteAsync(".obsidian/quanta-lists.json", """{"habits":"Routines"}""");
		await using var app = await ConnectAsync(mine.Key);
		Assert.Equal("- Call Omar (in Home): !Priority:High, %Status:Todo, @Date:05/01/2027 #family", (await CallAsync(app, "list_tasks", new { })).Text);
		Assert.Contains("- Old (in Home)", (await CallAsync(app, "list_tasks", new { include_done = true })).Text);
		Assert.Equal("- Run (in Gym days): @Repeat:every monday", (await CallAsync(app, "list_tasks", new { habits = true })).Text);
	}

	[Fact]
	public async Task A_hidden_folder_for_tasks_stays_hidden()
	{
		var mine = await SetUpAsync();
		await mine.WriteAsync(".tasks/Home/Gift.md", "%Status:Todo");
		await mine.WriteAsync(".obsidian/quanta-lists.json", """{"folder":".tasks"}""");
		await using var app = await ConnectAsync(mine.Key);
		var (text, _) = await CallAsync(app, "list_tasks", new { });
		Assert.Contains("hidden", text);
		Assert.DoesNotContain("Gift", text);
	}

	[Fact]
	public async Task A_suggested_task_waits_for_the_user_and_is_done_by_the_browser()
	{
		var mine = await SetUpAsync();
		await using var app = await ConnectAsync(mine.Key);
		var (text, failed) = await CallAsync(app, "suggest_task", new { title = "اتصل بعمر", day = "2027-01-05", tags = new[] { "family" }, reason = "You asked" });
		Assert.False(failed, text);
		await CallAsync(app, "suggest_task_done", new { item = "Milk" });

		var waiting = await mine.ListAsync();
		Assert.Equal(["""{"do":"task","title":"اتصل بعمر","day":"2027-01-05","tags":["family"]}""", """{"do":"done","item":"Milk"}"""], waiting.Select(s => s.Action));
		Assert.Equal(("اتصل بعمر", "You asked", "Claude"), (waiting[0].Path, waiting[0].Reason, waiting[0].App));
		// The server knows no tasks, so it does not write anything itself.
		Assert.Equal(HttpStatusCode.Conflict, (await mine.User.PostAsJsonAsync($"{mine.Suggestions}/{waiting[0].Id}/accept", new { version = 0 })).StatusCode);
		(await mine.User.DeleteAsync($"{mine.Suggestions}/{waiting[0].Id}")).EnsureSuccessStatusCode();
		Assert.Single(await mine.ListAsync());
		Assert.True((await CallAsync(app, "suggest_task", new { title = " " })).Failed);
	}

	[Fact]
	public async Task A_read_only_key_does_not_get_the_suggest_tools()
	{
		var mine = await SetUpAsync(canSuggest: false);
		await mine.WriteAsync("Note.md", "text");
		await using var app = await ConnectAsync(mine.Key);
		Assert.Equal(["list_notes", "list_tasks", "read_note", "search_notes"], (await app.ListToolsAsync()).Select(t => t.Name).Order());
		await Assert.ThrowsAnyAsync<Exception>(() => CallAsync(app, "suggest_addition", new { path = "Note.md", text = "x" }));
		Assert.Empty(await mine.ListAsync());
	}

	[Fact]
	public async Task Keys_work_in_every_usual_header_and_stop_at_once_when_removed()
	{
		var mine = await SetUpAsync();
		await using (await ConnectAsync(mine.Key, prefix: "")) { }
		await using (await ConnectAsync(mine.Key, "X-Api-Key", "")) { }
		var overview = (await mine.User.GetFromJsonAsync<McpOverviewDto>("/api/mcp-keys"))!;
		Assert.NotNull(Assert.Single(overview.Keys).LastUsedAt);
		Assert.DoesNotContain(mine.Key, await mine.User.GetStringAsync("/api/mcp-keys"));

		// A key opens nothing but the MCP server, and the login cookie does not open that.
		var withKey = server.CreateClient();
		withKey.DefaultRequestHeaders.Add("Authorization", "Bearer " + mine.Key);
		Assert.Equal(HttpStatusCode.Unauthorized, (await withKey.GetAsync("/api/vaults")).StatusCode);
		var body = new { jsonrpc = "2.0", id = 1, method = "tools/list" };
		Assert.Equal(HttpStatusCode.Unauthorized, (await mine.User.PostAsJsonAsync("/api/mcp", body)).StatusCode);

		var stranger = await server.UserClientAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await stranger.DeleteAsync($"/api/mcp-keys/{mine.KeyId}")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound,
			(await stranger.PostAsJsonAsync("/api/mcp-keys", new { name = "x", vaultId = mine.Vault, canSuggest = true })).StatusCode);

		await using var app = await ConnectAsync(mine.Key);
		(await mine.User.DeleteAsync($"/api/mcp-keys/{mine.KeyId}")).EnsureSuccessStatusCode();
		await Assert.ThrowsAnyAsync<Exception>(() => CallAsync(app, "list_notes", new { }));
	}

	[Fact]
	public async Task The_admin_can_turn_connected_apps_off()
	{
		var mine = await SetUpAsync();
		var admin = await server.AdminClientAsync();
		var settings = (await admin.GetFromJsonAsync<NotesVault.Api.Admin.ServerSettingsDto>("/api/admin/settings"))!;
		(await admin.PutAsJsonAsync("/api/admin/settings", settings with { McpEnabled = false })).EnsureSuccessStatusCode();
		try
		{
			await Assert.ThrowsAnyAsync<Exception>(() => ConnectAsync(mine.Key));
		}
		finally
		{
			(await admin.PutAsJsonAsync("/api/admin/settings", settings)).EnsureSuccessStatusCode();
		}

		await using (await ConnectAsync(mine.Key)) { }
	}
}
