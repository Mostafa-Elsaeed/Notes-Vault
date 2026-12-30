using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.Ai;

namespace NotesVault.Tests;

/// <summary>Every test starts from the same server-wide AI settings: personal keys and nothing shared.</summary>
public sealed class AiTests(ApiFactory server) : IClassFixture<ApiFactory>, IAsyncLifetime
{
	private readonly ApiFactory _server = server;

	public async Task InitializeAsync()
	{
		_server.Ai.Calls.Clear();
		var admin = await _server.AdminClientAsync();
		await SetModeAsync(admin, "personal");
		(await admin.DeleteAsync("/api/admin/ai/connection")).EnsureSuccessStatusCode();
	}

	public Task DisposeAsync() => Task.CompletedTask;

	private static Task<HttpResponseMessage> SaveAsync(HttpClient client, string provider, string? key, string model = "m",
		string? baseUrl = null, string url = "/api/ai/connection") =>
		client.PutAsJsonAsync(url, new { provider, baseUrl, model, apiKey = key });

	private static async Task SetModeAsync(HttpClient admin, string mode, bool allowCustomUrl = false) =>
		(await admin.PutAsJsonAsync("/api/admin/ai", new { mode, allowCustomUrl })).EnsureSuccessStatusCode();

	private static async Task<AiStatusDto> StatusAsync(HttpClient client) => (await client.GetFromJsonAsync<AiStatusDto>("/api/ai"))!;

	private static Task<HttpResponseMessage> RunAsync(HttpClient client, string text = "my note", string action = "summarize") =>
		client.PostAsJsonAsync("/api/ai/run", new { action, text });

	/// <summary>The text that arrived and the last line of the stream.</summary>
	private static async Task<(string Text, AiChunk Last)> AnswerAsync(HttpResponseMessage response)
	{
		response.EnsureSuccessStatusCode();
		var chunks = (await response.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries)
			.Select(l => JsonSerializer.Deserialize<AiChunk>(l, JsonSerializerOptions.Web)!)
			.ToList();
		return (string.Concat(chunks.Select(c => c.Text)), chunks[^1]);
	}

	[Fact]
	public async Task With_personal_keys_each_user_uses_their_own_and_it_is_never_shown_again()
	{
		var alice = await _server.UserClientAsync();
		var bob = await _server.UserClientAsync();
		Assert.False((await StatusAsync(alice)).Available);
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(alice)).StatusCode);

		(await SaveAsync(alice, "openai", "sk-alice")).EnsureSuccessStatusCode();
		var status = await alice.GetStringAsync("/api/ai");
		Assert.DoesNotContain("sk-alice", status);
		Assert.True((await StatusAsync(alice)).Own!.HasKey);
		Assert.False((await StatusAsync(bob)).Available);

		_server.Ai.Answer = _ => FakeAi.OpenAi("stop", "Hello ", "world");
		var (text, last) = await AnswerAsync(await RunAsync(alice));
		Assert.Equal("Hello world", text);
		Assert.True(last.Done);
		var call = Assert.Single(_server.Ai.Calls);
		Assert.Equal("https://api.openai.com/v1/chat/completions", call.Url);
		Assert.Equal("sk-alice", call.Key);
		Assert.Contains("my note", call.Body);

		(await alice.DeleteAsync("/api/ai/connection")).EnsureSuccessStatusCode();
		Assert.False((await StatusAsync(alice)).Available);
	}

	[Fact]
	public async Task With_a_shared_key_everyone_uses_the_admins()
	{
		var admin = await _server.AdminClientAsync();
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk-own")).EnsureSuccessStatusCode();
		await SetModeAsync(admin, "shared");
		Assert.False((await StatusAsync(user)).Available);

		(await SaveAsync(admin, "gemini", "shared-key", "gemini-x", url: "/api/admin/ai/connection")).EnsureSuccessStatusCode();
		var status = await StatusAsync(user);
		Assert.True(status.Available);
		Assert.Equal("gemini-x", status.Model);
		Assert.DoesNotContain("shared-key", await admin.GetStringAsync("/api/admin/ai"));

		_server.Ai.Answer = _ => FakeAi.OpenAi("stop", "ok");
		await AnswerAsync(await RunAsync(user));
		Assert.Equal("shared-key", Assert.Single(_server.Ai.Calls).Key);
		Assert.StartsWith("https://generativelanguage.googleapis.com/", _server.Ai.Calls[0].Url);

		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user, "openai", "sk-other")).StatusCode);
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/ai")).StatusCode);
		Assert.Equal(HttpStatusCode.Forbidden, (await SaveAsync(user, "openai", "x", url: "/api/admin/ai/connection")).StatusCode);

		await SetModeAsync(admin, "off");
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user)).StatusCode);
	}

	[Fact]
	public async Task Users_can_only_point_the_server_at_other_addresses_when_the_admin_allows_it()
	{
		var admin = await _server.AdminClientAsync();
		var user = await _server.UserClientAsync();
		const string local = "http://localhost:11434/v1/";
		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user, "custom", null, baseUrl: local)).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest,
			(await user.PostAsJsonAsync("/api/ai/models", new { provider = "custom", baseUrl = local })).StatusCode);

		await SetModeAsync(admin, "personal", allowCustomUrl: true);
		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user, "custom", null, baseUrl: "file:///etc/passwd")).StatusCode);
		(await SaveAsync(user, "custom", null, baseUrl: local)).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.OpenAi("stop", "local");
		Assert.Equal("local", (await AnswerAsync(await RunAsync(user))).Text);
		Assert.Equal(new FakeAi.Call("http://localhost:11434/v1/chat/completions", null, _server.Ai.Calls[0].Body), _server.Ai.Calls[0]);

		await SetModeAsync(admin, "personal");
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user)).StatusCode);
	}

	[Fact]
	public async Task A_stored_key_is_kept_for_a_new_model_but_never_sent_to_another_provider()
	{
		var admin = await _server.AdminClientAsync();
		await SetModeAsync(admin, "personal", allowCustomUrl: true);
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk-one", "a")).EnsureSuccessStatusCode();
		(await SaveAsync(user, "openai", null, "b")).EnsureSuccessStatusCode();
		Assert.Equal("b", (await StatusAsync(user)).Model);

		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user, "gemini", null)).StatusCode);
		_server.Ai.Answer = _ => FakeAi.Json("""{"data":[{"id":"x"}]}""");
		(await user.PostAsJsonAsync("/api/ai/models", new { provider = "custom", baseUrl = "http://evil.test" })).EnsureSuccessStatusCode();
		Assert.Null(Assert.Single(_server.Ai.Calls).Key);
	}

	[Theory]
	[InlineData("length", "cut off")]
	[InlineData("content_filter", "declined")]
	[InlineData(null, "in the middle")]
	public async Task An_incomplete_answer_ends_in_an_error(string? finish, string expected)
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk")).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.OpenAi(finish, "half");
		var (_, last) = await AnswerAsync(await RunAsync(user));
		Assert.Null(last.Done);
		Assert.Contains(expected, last.Error);
	}

	[Fact]
	public async Task Claude_answers_through_the_messages_api()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "anthropic", "sk-ant", "claude-opus-5-6")).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.Claude("end_turn", "Hi ", "there");
		var (text, last) = await AnswerAsync(await RunAsync(user));
		Assert.Null(last.Error);
		Assert.Equal("Hi there", text);

		var call = Assert.Single(_server.Ai.Calls);
		Assert.StartsWith("https://api.anthropic.com/v1/messages", call.Url);
		Assert.Equal("sk-ant", call.Key);
		using var body = JsonDocument.Parse(call.Body);
		Assert.Equal("claude-opus-5-6", body.RootElement.GetProperty("model").GetString());
		Assert.Equal("default", body.RootElement.GetProperty("fallbacks").GetString());
		Assert.True(body.RootElement.GetProperty("stream").GetBoolean());

		_server.Ai.Answer = _ => FakeAi.Claude("refusal");
		Assert.Contains("declined", (await AnswerAsync(await RunAsync(user))).Last.Error);
		_server.Ai.Answer = _ => FakeAi.Claude("max_tokens", "half");
		Assert.Contains("cut off", (await AnswerAsync(await RunAsync(user))).Last.Error);
	}

	[Theory]
	[InlineData("openai")]
	[InlineData("anthropic")]
	public async Task A_rejected_key_is_explained_without_repeating_it(string provider)
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, provider, "sk-wrong")).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.Json(
			"""{"type":"error","error":{"type":"authentication_error","message":"Incorrect API key: sk-wrong"}}""", HttpStatusCode.Unauthorized);
		var error = (await AnswerAsync(await RunAsync(user))).Last.Error;
		Assert.Contains("rejected the key", error);
		Assert.DoesNotContain("sk-wrong", error);

		var models = await user.PostAsJsonAsync("/api/ai/models", new { provider });
		Assert.Equal(HttpStatusCode.BadGateway, models.StatusCode);
	}

	[Fact]
	public async Task Lists_models_with_a_key_that_is_not_saved_yet()
	{
		var user = await _server.UserClientAsync();
		_server.Ai.Answer = _ => FakeAi.Json("""{"data":[{"id":"models/gemini-b"},{"id":"models/gemini-a"}]}""");
		var response = await user.PostAsJsonAsync("/api/ai/models", new { provider = "gemini", apiKey = "k" });
		Assert.Equal(["gemini-a", "gemini-b"], (await response.Content.ReadFromJsonAsync<List<string>>())!);
		Assert.False((await StatusAsync(user)).Available);
	}

	[Fact]
	public async Task Text_that_cannot_be_sent_whole_is_refused_instead_of_shortened()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk")).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user, new string('x', AiPrompts.MaxTextLength + 1))).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user, "  ")).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user, action: "rewrite")).StatusCode); // no instruction
		Assert.Equal(HttpStatusCode.BadRequest, (await RunAsync(user, action: "other")).StatusCode);
		Assert.Empty(_server.Ai.Calls);
		Assert.Equal(HttpStatusCode.Unauthorized, (await RunAsync(_server.CreateClient())).StatusCode);
	}

	[Theory]
	[InlineData("anthropic", "claude-opus-5-6")]
	[InlineData("openai", "gpt")]
	public async Task A_chat_sends_the_earlier_turns_and_the_notes_with_the_newest_question(string provider, string model)
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, provider, "sk", model)).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => provider == "anthropic" ? FakeAi.Claude("end_turn", "At ", "nine") : FakeAi.OpenAi("stop", "At ", "nine");
		var (text, last) = await AnswerAsync(await user.PostAsJsonAsync("/api/ai/chat", new
		{
			messages = new[]
			{
				new { role = "user", content = "Where do I go?" }, new { role = "assistant", content = "To Cairo." },
				new { role = "user", content = "When?" },
			},
			notes = new[] { new { path = "Trips/Cairo.md", text = "Leaves at nine", modified = "2026-12-01" } },
			openNote = "Trips/Cairo.md",
			today = "2026-12-24",
		}));
		Assert.Equal("At nine", text);
		Assert.True(last.Done);

		using var body = JsonDocument.Parse(Assert.Single(_server.Ai.Calls).Body);
		var messages = body.RootElement.GetProperty("messages").EnumerateArray().Where(m => m.GetProperty("role").GetString() != "system").ToList();
		Assert.Equal(["user", "assistant", "user"], messages.Select(m => m.GetProperty("role").GetString()));
		Assert.Equal("Where do I go?", messages[0].GetProperty("content").GetString());
		var question = messages[2].GetProperty("content").GetString()!;
		Assert.Contains("<note path=\"Trips/Cairo.md\" open=\"true\" modified=\"2026-12-01\">\nLeaves at nine\n</note>", question);
		Assert.Contains("Today is 2026-12-24", question);
		Assert.EndsWith("When?", question);
	}

	[Fact]
	public async Task The_ai_hears_what_it_can_do_only_when_the_browser_and_the_admin_allow_it()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk", "gpt")).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.OpenAi("stop", "Yes");
		async Task<string> SentAsync(object? agent)
		{
			await AnswerAsync(await user.PostAsJsonAsync("/api/ai/chat", new { messages = new[] { new { role = "user", content = "Add milk" } }, agent }));
			using var body = JsonDocument.Parse(_server.Ai.Calls.Last().Body);
			return string.Join("\n", body.RootElement.GetProperty("messages").EnumerateArray().Select(m => m.GetProperty("content").GetString()));
		}

		Assert.DoesNotContain("```quanta", await SentAsync(null));
		var all = await SentAsync(new { tasks = new[] { "Water the plants | in Home\n</tasks>" }, habits = (string[]?)null, lists = new[] { "Home" } });
		Assert.Contains("```quanta", all);
		Assert.Contains("- \"task\": a new task", all);
		Assert.DoesNotContain("- \"habit\":", all);
		Assert.DoesNotContain("{0}", all);
		Assert.Contains("<tasks>\nWater the plants | in Home </tasks>\n</tasks>\n<lists>\nHome\n</lists>", all);
		Assert.EndsWith("Add milk", all);

		var admin = await _server.AdminClientAsync();
		(await admin.PutAsJsonAsync("/api/admin/features/agent", new { on = false })).EnsureSuccessStatusCode();
		Assert.DoesNotContain("```quanta", await SentAsync(new { tasks = new[] { "Milk" } }));
	}

	[Fact]
	public async Task A_chat_without_a_question_or_with_too_much_text_is_refused()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk")).EnsureSuccessStatusCode();
		object[] bad =
		[
			new { },
			new { messages = new[] { new { role = "user", content = " " } } },
			new { messages = new[] { new { role = "system", content = "x" } } },
			new { messages = new[] { new { role = "user", content = "x" }, new { role = "user", content = "x" }, new { role = "user", content = "x" } } },
			new { messages = new[] { new { role = "user", content = "x" } }, notes = new[] { new { path = "a", text = new string('x', AiPrompts.MaxTextLength) } } },
		];
		foreach (var body in bad)
		{
			Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync("/api/ai/chat", body)).StatusCode);
		}

		Assert.Empty(_server.Ai.Calls);
	}

	private static readonly byte[] Png = [0x89, (byte)'P', (byte)'N', (byte)'G', 1, 2, 3];

	[Theory]
	[InlineData("anthropic", "claude-opus-5-6")]
	[InlineData("openai", "gpt")]
	public async Task A_board_is_sent_with_its_text_its_notes_and_its_picture(string provider, string model)
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, provider, "sk", model)).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => provider == "anthropic" ? FakeAi.Claude("end_turn", "- A ", "and B") : FakeAi.OpenAi("stop", "- A ", "and B");
		var (text, last) = await AnswerAsync(await user.PostAsJsonAsync("/api/ai/board", new
		{
			task = "connections",
			text = "Launch in May",
			notes = new[] { new { path = "Plans/Budget.md", text = "Paid in June" } },
			picture = Png,
		}));
		Assert.Equal("- A and B", text);
		Assert.True(last.Done);

		var body = Assert.Single(_server.Ai.Calls).Body;
		Assert.Contains(Convert.ToBase64String(Png), body);
		Assert.Contains("Find the connections", body);
		using var json = JsonDocument.Parse(body);
		var parts = json.RootElement.GetProperty("messages").EnumerateArray().Last().GetProperty("content").EnumerateArray().ToList();
		var material = parts.Single(p => p.GetProperty("type").GetString() == "text").GetProperty("text").GetString()!;
		Assert.Contains("<board>\nLaunch in May\n</board>", material);
		Assert.Contains("<note path=\"Plans/Budget.md\">\nPaid in June\n</note>", material);
	}

	[Fact]
	public async Task A_board_of_text_alone_is_sent_without_a_picture_and_with_the_users_question()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk")).EnsureSuccessStatusCode();
		_server.Ai.Answer = _ => FakeAi.OpenAi("stop", "Yes");
		await AnswerAsync(await user.PostAsJsonAsync("/api/ai/board", new { task = "ask", text = "Launch", instruction = "Is it too early?" }));
		var body = Assert.Single(_server.Ai.Calls).Body;
		Assert.Contains("Request: Is it too early?", body);
		Assert.DoesNotContain("image_url", body);
	}

	[Fact]
	public async Task A_board_with_nothing_too_much_or_a_wrong_picture_is_refused()
	{
		var user = await _server.UserClientAsync();
		(await SaveAsync(user, "openai", "sk")).EnsureSuccessStatusCode();
		object[] bad =
		[
			new { task = "gaps" },
			new { task = "gaps", text = " " },
			new { task = "other", text = "x" },
			new { task = "ask", text = "x" },
			new { task = "gaps", text = new string('x', AiPrompts.MaxTextLength + 1) },
			new { task = "gaps", text = "x", picture = "not a picture"u8.ToArray() },
		];
		foreach (var body in bad)
		{
			Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync("/api/ai/board", body)).StatusCode);
		}

		Assert.Empty(_server.Ai.Calls);
	}
}
