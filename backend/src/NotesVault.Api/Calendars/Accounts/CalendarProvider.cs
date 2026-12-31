using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace NotesVault.Api.Calendars.Accounts;

/// <summary>What Google and Microsoft have in common: signing in with OAuth 2, and an API that speaks JSON.</summary>
public abstract class CalendarProvider(IHttpClientFactory http) : ICalendarProvider
{
	public const string HttpClientName = "calendar-accounts";

	/// <summary>Of a message from the provider.</summary>
	private const int MaxDetail = 200;

	public abstract string Id { get; }
	public abstract string Name { get; }

	protected abstract string Scope { get; }

	/// <summary>Of <see cref="Scope"/>, without which nothing works.</summary>
	protected abstract string[] Needed { get; }

	protected abstract string SignInPage(CalendarApp app);
	protected abstract string TokenAddress(CalendarApp app);

	/// <summary>What the provider needs on its page beyond the standard.</summary>
	protected abstract Dictionary<string, string?> SignInExtras { get; }

	public string SignInUrl(CalendarApp app, string returnTo, string state, string challenge) =>
		SignInPage(app) + QueryString.Create(new Dictionary<string, string?>(SignInExtras)
		{
			["client_id"] = app.ClientId,
			["redirect_uri"] = returnTo,
			["response_type"] = "code",
			["scope"] = Scope,
			["state"] = state,
			["code_challenge"] = challenge,
			["code_challenge_method"] = "S256",
		});

	public async Task<Tokens> SignInAsync(CalendarApp app, string returnTo, string code, string verifier, CancellationToken ct)
	{
		var tokens = await AskForTokensAsync(app, new() { ["grant_type"] = "authorization_code", ["code"] = code, ["redirect_uri"] = returnTo, ["code_verifier"] = verifier }, ct);
		// People can leave out a part of what an app asks for.
		var isAllowed = Needed.All(n => tokens.Scope.Contains(n, StringComparison.OrdinalIgnoreCase));
		return isAllowed && tokens.Refresh is not null
			? tokens
			: throw new CalendarProviderException($"{Name} did not allow everything that is needed. Connect again, and allow both seeing your calendars and changing events.");
	}

	public Task<Tokens> RefreshAsync(CalendarApp app, string refreshToken, CancellationToken ct) =>
		AskForTokensAsync(app, new() { ["grant_type"] = "refresh_token", ["refresh_token"] = refreshToken }, ct);

	public virtual Task ForgetAsync(string refreshToken, CancellationToken ct) => Task.CompletedTask;

	public abstract Task<RemoteAccount> GetAccountAsync(string token, CancellationToken ct);
	public abstract Task<List<CalendarEventDto>> GetEventsAsync(string token, CalendarRef calendar, DateOnly from, DateOnly to, CancellationToken ct);
	public abstract Task AddAsync(string token, string calendar, EventChange what, CancellationToken ct);
	public abstract Task ChangeAsync(string token, string calendar, string id, EventChange change, CancellationToken ct);
	public abstract Task DeleteAsync(string token, string calendar, string id, CancellationToken ct);

	private async Task<Tokens> AskForTokensAsync(CalendarApp app, Dictionary<string, string> form, CancellationToken ct)
	{
		(form["client_id"], form["client_secret"]) = (app.ClientId, app.Secret);
		var (status, answer) = await PostFormAsync(TokenAddress(app), form, ct);
		if (status != HttpStatusCode.OK)
		{
			throw Text(answer, "error") switch
			{
				"invalid_grant" or "interaction_required" => new CalendarProviderException($"Sign in to {Name} again.", needsSignIn: true),
				"invalid_client" or "unauthorized_client" => new CalendarProviderException($"{Name} does not know this server any more. Its admin has to check the client ID and secret."),
				_ => Failed(status, Text(answer, "error_description")),
			};
		}

		var access = Text(answer, "access_token") ?? throw Failed(status, null);
		var seconds = answer.TryGetProperty("expires_in", out var e) && e.TryGetInt32(out var s) ? s : 0;
		return new Tokens(access, TimeSpan.FromSeconds(seconds), Text(answer, "refresh_token"), Text(answer, "scope") ?? "");
	}

	protected Task<(HttpStatusCode Status, JsonElement Answer)> PostFormAsync(string url, Dictionary<string, string> form, CancellationToken ct) =>
		SendAsync(new HttpRequestMessage(HttpMethod.Post, url) { Content = new FormUrlEncodedContent(form) }, ct);

	/// <returns>Nothing when the answer has no text.</returns>
	protected async Task<JsonElement> CallAsync(HttpMethod method, string url, string token, object? body, CancellationToken ct, (string Name, string Value)? header = null)
	{
		var request = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
		request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
		if (header is var (name, value))
		{
			request.Headers.Add(name, value);
		}

		var (status, answer) = await SendAsync(request, ct);
		return (int)status is >= 200 and < 300 ? answer : throw status switch
		{
			HttpStatusCode.Unauthorized => new CalendarProviderException($"{Name} wants to know again who you are. Try once more.", needsSignIn: false),
			HttpStatusCode.NotFound or HttpStatusCode.Gone => new CalendarProviderException($"This is not in {Name} any more."),
			_ => Failed(status, Find(answer, "error") is { } error ? Text(error, "message") : null),
		};
	}

	private async Task<(HttpStatusCode, JsonElement)> SendAsync(HttpRequestMessage request, CancellationToken ct)
	{
		using (request)
		{
			try
			{
				using var client = http.CreateClient(HttpClientName);
				using var response = await client.SendAsync(request, ct);
				var text = await response.Content.ReadAsStringAsync(ct);
				return (response.StatusCode, Parse(text));
			}
			catch (HttpRequestException)
			{
				throw new CalendarProviderException($"{Name} cannot be reached now.");
			}
			catch (OperationCanceledException) when (!ct.IsCancellationRequested)
			{
				throw new CalendarProviderException($"{Name} did not answer in time.");
			}
		}
	}

	private static JsonElement Parse(string text)
	{
		try
		{
			using var json = JsonDocument.Parse(text.Length == 0 ? "{}" : text);
			return json.RootElement.Clone();
		}
		catch (JsonException)
		{
			return JsonSerializer.SerializeToElement(new { });
		}
	}

	private CalendarProviderException Failed(HttpStatusCode status, string? detail) =>
		new($"{Name} answered with an error ({(int)status}){(detail is null ? "." : $": {(detail.Length > MaxDetail ? detail[..MaxDetail] + "…" : detail)}")}");

	// ---------- reading answers ----------

	protected static JsonElement? Find(JsonElement json, string name) =>
		json.ValueKind == JsonValueKind.Object && json.TryGetProperty(name, out var value) && value.ValueKind != JsonValueKind.Null ? value : null;

	protected static string? Text(JsonElement json, string name) => Find(json, name) is { ValueKind: JsonValueKind.String } value ? value.GetString() : null;

	protected static bool Is(JsonElement json, string name, bool usual = false) => Find(json, name) switch
	{
		{ ValueKind: JsonValueKind.True } => true,
		{ ValueKind: JsonValueKind.False } => false,
		_ => usual,
	};

	protected static IEnumerable<JsonElement> List(JsonElement json, string name) => Find(json, name) is { ValueKind: JsonValueKind.Array } list ? list.EnumerateArray() : [];
}
