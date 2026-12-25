using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using NotesVault.Api.Live;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class LiveTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private sealed class Listener(HttpResponseMessage response, StreamReader reader) : IDisposable
	{
		public async Task<VaultChange> NextAsync()
		{
			using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
			string? line;
			do
			{
				line = await reader.ReadLineAsync(timeout.Token) ?? throw new EndOfStreamException();
			}
			while (line == "");
			return JsonSerializer.Deserialize<VaultChange>(line, JsonSerializerOptions.Web)!;
		}

		public void Dispose() => response.Dispose();
	}

	private static async Task<Listener> ListenAsync(HttpClient client, Guid vault, string? since = null)
	{
		var response = await client.GetAsync($"/api/vaults/{vault}/changes?since={since}", HttpCompletionOption.ResponseHeadersRead);
		response.EnsureSuccessStatusCode();
		return new Listener(response, new StreamReader(await response.Content.ReadAsStreamAsync()));
	}

	private async Task<(HttpClient Client, Guid Vault)> VaultAsync()
	{
		var client = await server.UserClientAsync();
		return (client, (await (await client.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id);
	}

	private static async Task WriteAsync(HttpClient client, Guid vault, string path, string content) =>
		(await client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content })).EnsureSuccessStatusCode();

	[Fact]
	public async Task Open_apps_hear_of_every_change()
	{
		var (client, vault) = await VaultAsync();
		using var listener = await ListenAsync(client, vault);
		using var second = await ListenAsync(client, vault);
		Assert.True((await listener.NextAsync()).Relist);

		await WriteAsync(client, vault, "Trips/Rome.md", "a");
		var created = await listener.NextAsync();
		Assert.Equal(["Trips", "Trips/Rome.md"], created.Changed.Select(c => c.Path).Order());
		Assert.False(created.Relist);

		await WriteAsync(client, vault, "Trips/Rome.md", "b");
		Assert.Equal(("Trips/Rome.md", 2), (await listener.NextAsync()).Changed.Select(c => (c.Path, c.Version)).Single());

		// Nothing has changed, so nothing is said: the next line is about the folder.
		await WriteAsync(client, vault, "Trips/Rome.md", "b");
		(await client.PostAsJsonAsync($"/api/vaults/{vault}/rename", new { from = "Trips", to = "Travel" })).EnsureSuccessStatusCode();
		var renamed = await listener.NextAsync();
		Assert.Equal([new RenamedDto("Trips", "Travel"), new RenamedDto("Trips/Rome.md", "Travel/Rome.md")], renamed.Renamed.OrderBy(r => r.From));

		(await client.DeleteAsync($"/api/vaults/{vault}/entries?path=Travel")).EnsureSuccessStatusCode();
		var removed = await listener.NextAsync();
		Assert.True(removed.Relist);

		// The other listener got the same.
		VaultChange last;
		do
		{
			last = await second.NextAsync();
		}
		while (last.At != removed.At);
	}

	[Fact]
	public async Task Who_comes_back_is_told_whether_something_was_missed()
	{
		var (client, vault) = await VaultAsync();
		string at;
		using (var listener = await ListenAsync(client, vault))
		{
			at = (await listener.NextAsync()).At;
		}

		using (var listener = await ListenAsync(client, vault, at))
		{
			Assert.False((await listener.NextAsync()).Relist);
		}

		await WriteAsync(client, vault, "a.md", "a");
		using (var listener = await ListenAsync(client, vault, at))
		{
			Assert.True((await listener.NextAsync()).Relist);
		}
	}

	[Fact]
	public async Task Nobody_hears_of_the_vaults_of_others()
	{
		var (client, vault) = await VaultAsync();
		var (other, otherVault) = await VaultAsync();
		Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/vaults/{vault}/changes")).StatusCode);
		Assert.Equal(HttpStatusCode.Unauthorized, (await server.CreateClient().GetAsync($"/api/vaults/{vault}/changes")).StatusCode);

		using var listener = await ListenAsync(other, otherVault);
		await listener.NextAsync();
		await WriteAsync(client, vault, "secret.md", "a");
		await WriteAsync(other, otherVault, "mine.md", "a");
		Assert.Equal("mine.md", (await listener.NextAsync()).Changed.Single().Path);
	}

	[Fact]
	public async Task Many_changes_and_slow_listeners_lead_to_a_new_list()
	{
		var feed = new VaultFeed();
		var vault = Guid.NewGuid();
		using var slow = feed.Subscribe(vault);
		EntryStatDto Entry(int i) => new($"{i}.md", "file", 0, 0, 0, 1, false);
		feed.Publish(vault, Enumerable.Range(0, VaultFeed.MaxListed + 1).Select(Entry).ToList(), [], relist: false);
		var change = await slow.Changes.ReadAsync();
		Assert.True(change.Relist);
		Assert.Empty(change.Changed);

		for (var i = 0; i < 500; i++)
		{
			feed.Publish(vault, [Entry(i)], [], relist: false);
		}

		var count = 0;
		await foreach (var _ in slow.Changes.ReadAllAsync())
		{
			count++;
		}

		Assert.InRange(count, 1, 499);
		using var again = feed.Subscribe(vault);
		Assert.NotEqual(slow.At, again.At);
	}
}
