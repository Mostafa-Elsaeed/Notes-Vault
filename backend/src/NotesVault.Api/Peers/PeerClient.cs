using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

public class PeerException(string message) : Exception(message);

/// <summary>Reaches the other server of outgoing links, with the key it gave.</summary>
public class PeerClients(IHttpClientFactory http, IDataProtectionProvider protection, PeerIdentity identity)
{
	public const string HttpClientName = "peers";

	private IDataProtector Protector => protection.CreateProtector("NotesVault.Peers.Key");

	public string Encrypt(string key) => Protector.Protect(key);

	public PeerClient Open(PeerLink link)
	{
		var client = http.CreateClient(HttpClientName);
		client.BaseAddress = new Uri(link.Url!.TrimEnd('/') + "/");
		client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", Protector.Unprotect(link.EncryptedKey!));
		return new PeerClient(client);
	}

	/// <summary>Both servers say who they are, and which way changes go.</summary>
	public async Task<PeerHello> GreetAsync(PeerLink link, CancellationToken ct)
	{
		using var client = Open(link);
		var mine = await identity.HelloAsync(ct);
		var hello = await client.HelloAsync(mine with { Flow = link.Flow }, ct);
		if (hello.ServerId == mine.ServerId)
		{
			throw new PeerException("That address is this server. Use the address of the other server.");
		}

		return hello;
	}
}

/// <summary>What can be asked of the other server. The answers are in <see cref="PeerResponder"/> there.</summary>
public sealed class PeerClient(HttpClient http) : IDisposable
{
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	public Task<PeerHello> HelloAsync(PeerHello mine, CancellationToken ct) => PostAsync<PeerHello>("api/peer/hello", mine, ct);

	public Task<PeerNews> NewsAsync(PeerNewsRequest news, CancellationToken ct) => PostAsync<PeerNews>("api/peer/news", news, ct);

	/// <param name="all">Everything, and files without their content.</param>
	public Task<PeerPage> ChangesAsync(PeerTable table, long since, bool all, CancellationToken ct) =>
		GetAsync<PeerPage>($"api/peer/changes?table={table}&since={since}{(all ? "&all=true" : "")}", ct);

	/// <summary>One file with its content, or nothing when it is gone.</summary>
	public async Task<PeerItem?> EntryAsync(Guid id, CancellationToken ct) =>
		(await GetAsync<PeerPage>($"api/peer/entry?id={id}", ct)).Items.FirstOrDefault();

	public Task FinishAsync(bool revert, CancellationToken ct) =>
		PostAsync<PeerApplyResponse>("api/peer/finish", new PeerFinishRequest(revert), ct);

	/// <summary>
	/// Sends changes in one request, or in smaller ones when something in front of the other server refuses it for its
	/// size: many web proxies allow only a few megabytes, and that must not stop all the rest from being synced.
	/// </summary>
	public async Task<List<PeerItemResult>> SendAsync(List<PeerItem> items, CancellationToken ct,
		bool full = false, bool force = false)
	{
		using (var response = await http.PostAsJsonAsync("api/peer/apply", new PeerApplyRequest(items, full, force), Json, ct))
		{
			if (response.StatusCode != HttpStatusCode.RequestEntityTooLarge)
			{
				return (await ReadAsync<PeerApplyResponse>(response, ct)).Results;
			}
		}

		if (items.Count == 1)
		{
			return
			[
				new PeerItemResult(items[0].Id, "skipped", Message: "too large for the web proxy in front of the other server. "
					+ "Allow larger requests there (client_max_body_size in nginx), then remove this link and link again."),
			];
		}

		var half = items.Count / 2;
		var results = await SendAsync(items[..half], ct, full, force);
		results.AddRange(await SendAsync(items[half..], ct, full, force));
		return results;
	}

	public void Dispose() => http.Dispose();

	private async Task<T> GetAsync<T>(string path, CancellationToken ct)
	{
		using var response = await http.GetAsync(path, ct);
		return await ReadAsync<T>(response, ct);
	}

	private async Task<T> PostAsync<T>(string path, object body, CancellationToken ct)
	{
		using var response = await http.PostAsJsonAsync(path, body, Json, ct);
		return await ReadAsync<T>(response, ct);
	}

	private static async Task<T> ReadAsync<T>(HttpResponseMessage response, CancellationToken ct)
	{
		if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
		{
			throw new PeerException("The other server did not accept the key. Create a new key there and connect again.");
		}

		if (response.StatusCode == HttpStatusCode.NotFound)
		{
			throw new PeerException("No Quanta server with server sync answered at that address.");
		}

		if (!response.IsSuccessStatusCode)
		{
			var detail = await response.Content.ReadAsStringAsync(ct);
			var message = TryDetail(detail) ?? $"The other server answered {(int)response.StatusCode} {response.ReasonPhrase}.";
			throw new PeerException(message);
		}

		try
		{
			return await response.Content.ReadFromJsonAsync<T>(Json, ct)
				?? throw new PeerException("The other server sent an empty answer.");
		}
		catch (JsonException)
		{
			throw new PeerException("The other server's answer was not understood. Is that the address of a Quanta server?");
		}
	}

	private static string? TryDetail(string body)
	{
		try
		{
			using var doc = JsonDocument.Parse(body);
			return doc.RootElement.TryGetProperty("detail", out var d) ? d.GetString() : null;
		}
		catch (JsonException)
		{
			return null;
		}
	}
}
