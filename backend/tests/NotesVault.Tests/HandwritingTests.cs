using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.Ai;
using NotesVault.Api.Handwriting;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class HandwritingTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private const string Ink = "Papers/Paper.pdf.ink";
	private static readonly byte[] Png = [0x89, (byte)'P', (byte)'N', (byte)'G', 1, 2, 3];

	private static void Ok(HttpResponseMessage response) => Assert.True(response.IsSuccessStatusCode, response.StatusCode.ToString());

	private async Task<(HttpClient Client, string Vault)> StartAsync(string provider = "openai", bool on = true)
	{
		lock (server.Ai.Calls)
		{
			server.Ai.Calls.Clear();
		}

		var client = await server.UserClientAsync();
		var vault = (await (await client.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>())!;
		Ok(await client.PutAsJsonAsync("/api/ai/connection", new { provider, model = provider == "openai" ? "m" : "claude-opus-5-6", apiKey = "sk" }));
		if (on)
		{
			Ok(await client.PutAsJsonAsync("/api/ai/handwriting", new { on = true }));
		}

		var url = $"/api/vaults/{vault.Id}";
		Ok(await client.PutAsync($"{url}/raw?path=Papers/Paper.pdf", new ByteArrayContent([1, 2, 3])));
		Ok(await WriteAsync(client, url, Ink, "{\"strokes\":[]}"));
		return (client, url);
	}

	private static Task<HttpResponseMessage> WriteAsync(HttpClient client, string vault, string path, string content) =>
		client.PutAsJsonAsync($"{vault}/files", new { path, content });

	private static Task<HttpResponseMessage> PostReadAsync(HttpClient client, string vault, string path, string key, int page = 1, byte[]? png = null) =>
		client.PostAsync($"{vault}/handwriting/read?path={Uri.EscapeDataString(path)}&key={key}&page={page}", new ByteArrayContent(png ?? Png));

	private static async Task<AiChunk> ReadAsync(HttpClient client, string vault, string path, string key, int page = 1)
	{
		var response = await PostReadAsync(client, vault, path, key, page);
		Ok(response);
		var last = (await response.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries)[^1];
		return JsonSerializer.Deserialize<AiChunk>(last, JsonSerializerOptions.Web)!;
	}

	private static async Task<List<string>> SyncAsync(HttpClient client, string vault, string path, int version, params (string Key, int Page)[] parts)
	{
		var response = await client.PostAsJsonAsync($"{vault}/handwriting/sync",
			new { path, version, parts = parts.Select(p => new { key = p.Key, page = p.Page }) });
		Ok(response);
		return (await response.Content.ReadFromJsonAsync<HandwritingSyncDto>())!.Missing;
	}

	private static async Task<List<SearchHitDto>> SearchAsync(HttpClient client, string vault, string text) =>
		(await client.GetFromJsonAsync<List<SearchHitDto>>($"{vault}/search?q={Uri.EscapeDataString(text)}"))!;

	private static async Task<List<HandwritingFileDto>> ListAsync(HttpClient client, string vault) =>
		(await client.GetFromJsonAsync<List<HandwritingFileDto>>($"{vault}/handwriting"))!;

	[Fact]
	public async Task Handwriting_on_a_pdf_is_read_once_and_found_with_its_page()
	{
		var (client, vault) = await StartAsync();
		Assert.Equal(["a", "b"], await SyncAsync(client, vault, Ink, 1, ("a", 2), ("b", 5)));
		Assert.Empty(await ListAsync(client, vault));

		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "Budget\\n", "for the Garden");
		Assert.True((await ReadAsync(client, vault, Ink, "a", 2)).Done);
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "NONE");
		Assert.True((await ReadAsync(client, vault, Ink, "b", 5)).Done);
		Assert.Contains("data:image/png;base64," + Convert.ToBase64String(Png), server.Ai.Calls[0].Body);
		Assert.Equal(HttpStatusCode.Conflict, (await PostReadAsync(client, vault, Ink, "a")).StatusCode);
		Assert.Equal(2, server.Ai.Calls.Count);

		Assert.Empty(await SyncAsync(client, vault, Ink, 1, ("a", 2), ("b", 5)));
		Assert.Equal([new HandwritingFileDto(Ink, 1)], await ListAsync(client, vault));

		// Across the end of a line, in any case.
		var hit = Assert.Single(await SearchAsync(client, vault, "budget FOR the garden"));
		Assert.Equal(new SearchHitDto("Papers/Paper.pdf", "Budget for the Garden", 2, true), hit);
		Assert.Empty(await SearchAsync(client, vault, "none"));

		// The name fits as well: the PDF is there once, with what is written on it.
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "a paper");
		await ReadAsync(client, vault, Ink, "c", 9);
		Assert.Equal(9, Assert.Single(await SearchAsync(client, vault, "paper")).Page);
	}

	[Fact]
	public async Task What_is_erased_is_forgotten_once_the_rest_is_read()
	{
		var (client, vault) = await StartAsync();
		Ok(await WriteAsync(client, vault, "Board.excalidraw", """{"elements":[{"text":"typed"}]}"""));
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "old words");
		await ReadAsync(client, vault, "Board.excalidraw", "a");
		await SyncAsync(client, vault, "Board.excalidraw", 1, ("a", 1));
		Assert.Equal(new SearchHitDto("Board.excalidraw", "old words", null, true), Assert.Single(await SearchAsync(client, vault, "old words")));
		Assert.False(Assert.Single(await SearchAsync(client, vault, "typed")).Handwriting);

		Assert.Equal(["b"], await SyncAsync(client, vault, "Board.excalidraw", 1, ("b", 1)));
		Assert.Single(await SearchAsync(client, vault, "old words"));
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "كلمات جديدة");
		await ReadAsync(client, vault, "Board.excalidraw", "b");
		Assert.Empty(await SyncAsync(client, vault, "Board.excalidraw", 1, ("b", 1)));
		Assert.Empty(await SearchAsync(client, vault, "old words"));
		Assert.Single(await SearchAsync(client, vault, "جديدة"));

		// It follows the file.
		Ok(await client.PostAsJsonAsync($"{vault}/rename", new { from = "Board.excalidraw", to = "Ideas/Plan.excalidraw" }));
		Assert.Equal("Ideas/Plan.excalidraw", Assert.Single(await SearchAsync(client, vault, "جديدة")).Path);
		Ok(await client.DeleteAsync($"{vault}/entries?path=Ideas/Plan.excalidraw"));
		Assert.Empty(await SearchAsync(client, vault, "جديدة"));
	}

	[Fact]
	public async Task Claude_gets_the_picture_and_what_it_declines_is_not_asked_again()
	{
		var (client, vault) = await StartAsync("anthropic");
		server.Ai.Answer = _ => FakeAi.Claude("refusal");
		Assert.True((await ReadAsync(client, vault, Ink, "a")).Done);
		using var body = JsonDocument.Parse(Assert.Single(server.Ai.Calls).Body);
		var content = body.RootElement.GetProperty("messages")[0].GetProperty("content");
		Assert.Equal("image", content[0].GetProperty("type").GetString());
		Assert.Equal("image/png", content[0].GetProperty("source").GetProperty("media_type").GetString());
		Assert.Equal(Convert.ToBase64String(Png), content[0].GetProperty("source").GetProperty("data").GetString());
		Assert.Empty(await SyncAsync(client, vault, Ink, 1, ("a", 1)));
	}

	[Fact]
	public async Task A_problem_of_the_provider_leaves_the_part_for_later()
	{
		var (client, vault) = await StartAsync();
		server.Ai.Answer = _ => FakeAi.OpenAi(null, "half an ans");
		Assert.NotNull((await ReadAsync(client, vault, Ink, "a")).Error);
		Assert.Equal(["a"], await SyncAsync(client, vault, Ink, 1, ("a", 1)));
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "all of it");
		Assert.True((await ReadAsync(client, vault, Ink, "a")).Done);
	}

	[Fact]
	public async Task Nothing_is_read_unless_the_user_wants_it()
	{
		var (client, vault) = await StartAsync(on: false);
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "secret");
		Assert.False((await client.GetFromJsonAsync<AiStatusDto>("/api/ai"))!.ReadHandwriting);
		Assert.Equal(HttpStatusCode.BadRequest, (await PostReadAsync(client, vault, Ink, "a")).StatusCode);

		Ok(await client.PutAsJsonAsync("/api/ai/handwriting", new { on = true }));
		Assert.True((await client.GetFromJsonAsync<AiStatusDto>("/api/ai"))!.ReadHandwriting);
		Ok(await WriteAsync(client, vault, "Note.md", "text"));
		Assert.Equal(HttpStatusCode.BadRequest, (await PostReadAsync(client, vault, "Note.md", "a")).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await PostReadAsync(client, vault, Ink, "../a")).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await PostReadAsync(client, vault, Ink, "a", png: [1, 2, 3, 4, 5])).StatusCode);

		var stranger = await server.UserClientAsync();
		Ok(await stranger.PutAsJsonAsync("/api/ai/handwriting", new { on = true }));
		Assert.Equal(HttpStatusCode.NotFound, (await PostReadAsync(stranger, vault, Ink, "a")).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"{vault}/handwriting")).StatusCode);
		Assert.Empty(server.Ai.Calls);
	}

	[Fact]
	public async Task Locking_a_folder_forgets_what_was_read_in_it()
	{
		var (client, vault) = await StartAsync();
		server.Ai.Answer = _ => FakeAi.OpenAi("stop", "private words");
		await ReadAsync(client, vault, Ink, "a");
		await SyncAsync(client, vault, Ink, 1, ("a", 1));
		Assert.Single(await SearchAsync(client, vault, "private words"));

		Ok(await WriteAsync(client, vault, "Papers/.locked.json", "{}"));
		Assert.Empty(await SearchAsync(client, vault, "private words"));
		Ok(await WriteAsync(client, vault, Ink, "nvlock1:" + Convert.ToBase64String(new byte[60])));
		Assert.Empty(await ListAsync(client, vault));
		Assert.Equal(HttpStatusCode.BadRequest, (await PostReadAsync(client, vault, Ink, "b")).StatusCode);

		// Nor is it back when the lock is gone.
		Ok(await WriteAsync(client, vault, "Papers/.locked.json", """{"removing":true}"""));
		Ok(await WriteAsync(client, vault, Ink, "{}"));
		Ok(await client.DeleteAsync($"{vault}/entries?path=Papers/.locked.json"));
		Assert.Empty(await SearchAsync(client, vault, "private words"));
		Assert.Single(server.Ai.Calls);
	}
}
