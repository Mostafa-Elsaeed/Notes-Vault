using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace NotesVault.Api.Calendars.Accounts;

/// <summary>Whether the Google Tasks API can be used for an account.</summary>
public enum TasksReady
{
	/// <summary>The API answers: task sync can work.</summary>
	Ok,

	/// <summary>The API is on, but this sign-in did not include the tasks permission. The person signs in again to add it.</summary>
	NeedsPermission,

	/// <summary>The API is not turned on in the Google Cloud project behind this server.</summary>
	NotTurnedOn,

	/// <summary>Something else went wrong; the detail says what.</summary>
	Error,
}

/// <param name="Lists">How many task lists the account has, when it could be read.</param>
public record TasksProbe(TasksReady State, string Detail, int Lists);

/// <summary>
/// The Google Tasks API (https://tasks.googleapis.com), a service apart from Google Calendar with its own permission.
/// For now this only probes whether it can be used, so the admin learns if the API still has to be turned on.
/// </summary>
/// <param name="Due">The day it is due on. Google keeps the date only.</param>
public record GoogleTask(string Title, DateOnly Due, bool Done);

/// <summary>A task as it stands at Google, for reading back what changed there.</summary>
/// <param name="Due">Null when the task has no due day at Google.</param>
public record GoogleTaskRow(string Id, string Title, DateOnly? Due, bool Done);

public class GoogleTasks(IHttpClientFactory http)
{
	private const string Api = "https://tasks.googleapis.com/tasks/v1";

	/// <summary>The account's first, main list. Google understands "@default" for it.</summary>
	public const string DefaultList = "@default";

	/// <summary>Finds the vault's own task list by title, or makes it, so one vault's tasks stay apart from another's.</summary>
	/// <returns>The id of the list at Google.</returns>
	public async Task<string> EnsureListAsync(string token, string title, CancellationToken ct)
	{
		var lists = await CallAsync(HttpMethod.Get, $"{Api}/users/@me/lists?maxResults=100", token, null, ct);
		if (lists?.TryGetProperty("items", out var items) == true && items.ValueKind == JsonValueKind.Array)
		{
			foreach (var item in items.EnumerateArray())
			{
				if (item.TryGetProperty("title", out var t) && t.GetString() == title
					&& item.TryGetProperty("id", out var id) && id.GetString() is { } existing)
				{
					return existing;
				}
			}
		}

		var made = await CallAsync(HttpMethod.Post, $"{Api}/users/@me/lists", token, new { title }, ct);
		return (made?.TryGetProperty("id", out var newId) == true ? newId.GetString() : null)
			?? throw new CalendarProviderException("Google did not give the new task list an id.");
	}

	/// <summary>All the tasks Google holds in a list, so changes made there can be read back.</summary>
	public async Task<List<GoogleTaskRow>> ListAllAsync(string token, string list, CancellationToken ct)
	{
		var rows = new List<GoogleTaskRow>();
		string? page = null;
		do
		{
			var url = $"{Api}/lists/{Uri.EscapeDataString(list)}/tasks?showCompleted=true&showHidden=true&maxResults=100"
				+ (page is null ? "" : $"&pageToken={Uri.EscapeDataString(page)}");
			var answer = await CallAsync(HttpMethod.Get, url, token, null, ct);
			if (answer?.TryGetProperty("items", out var items) == true && items.ValueKind == JsonValueKind.Array)
			{
				rows.AddRange(items.EnumerateArray().Select(RowOf).OfType<GoogleTaskRow>());
			}

			page = answer?.TryGetProperty("nextPageToken", out var next) == true ? next.GetString() : null;
		}
		while (page is not null);
		return rows;
	}

	private static GoogleTaskRow? RowOf(JsonElement item)
	{
		if (item.TryGetProperty("id", out var id) != true || id.GetString() is not { } taskId)
		{
			return null;
		}

		// A task Google keeps only to remember a deletion is hidden and has no title; skip it.
		if (item.TryGetProperty("deleted", out var deleted) && deleted.ValueKind == JsonValueKind.True)
		{
			return null;
		}

		var title = item.TryGetProperty("title", out var t) ? t.GetString() ?? "" : "";
		var done = item.TryGetProperty("status", out var s) && s.GetString() == "completed";
		DateOnly? due = item.TryGetProperty("due", out var d) && d.GetString() is { Length: >= 10 } text
			&& DateOnly.TryParse(text[..10], CultureInfo.InvariantCulture, out var day) ? day : null;
		return new GoogleTaskRow(taskId, title.Trim(), due, done);
	}

	/// <returns>The id of the new task at Google.</returns>
	public async Task<string> CreateAsync(string token, string list, GoogleTask task, CancellationToken ct)
	{
		var answer = await CallAsync(HttpMethod.Post, $"{Api}/lists/{Uri.EscapeDataString(list)}/tasks", token, Body(task), ct);
		return (answer?.TryGetProperty("id", out var id) == true ? id.GetString() : null) ?? throw new CalendarProviderException("Google did not give the new task an id.");
	}

	public Task ChangeAsync(string token, string list, string id, GoogleTask task, CancellationToken ct) =>
		CallAsync(HttpMethod.Patch, TaskUrl(list, id), token, Body(task), ct);

	public Task DeleteAsync(string token, string list, string id, CancellationToken ct) =>
		CallAsync(HttpMethod.Delete, TaskUrl(list, id), token, null, ct);

	private static string TaskUrl(string list, string id) => $"{Api}/lists/{Uri.EscapeDataString(list)}/tasks/{Uri.EscapeDataString(id)}";

	/// <summary>Reopening a task needs the completed time cleared, so it is always sent.</summary>
	private static object Body(GoogleTask task) => new
	{
		title = task.Title,
		due = task.Due.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + "T00:00:00.000Z",
		status = task.Done ? "completed" : "needsAction",
		completed = task.Done ? DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss'.000Z'", CultureInfo.InvariantCulture) : null,
	};

	/// <returns>Null when the answer has no body, such as after a delete.</returns>
	private async Task<JsonElement?> CallAsync(HttpMethod method, string url, string token, object? body, CancellationToken ct)
	{
		using var client = http.CreateClient(CalendarProvider.HttpClientName);
		using var request = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
		request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
		HttpResponseMessage response;
		try
		{
			response = await client.SendAsync(request, ct);
		}
		catch (HttpRequestException)
		{
			throw new CalendarProviderException("Google Tasks cannot be reached now.");
		}

		using (response)
		{
			var text = await response.Content.ReadAsStringAsync(ct);
			if (response.IsSuccessStatusCode)
			{
				return text.Length == 0 ? null : JsonDocument.Parse(text).RootElement.Clone();
			}

			var (reason, message) = Error(text);
			throw response.StatusCode switch
			{
				// The token is not (or no longer) allowed to change tasks: the person signs in again and allows it.
				HttpStatusCode.Unauthorized => new CalendarProviderException("Sign in to Google again and allow Tasks.", needsSignIn: true),
				HttpStatusCode.Forbidden when reason is "ACCESS_TOKEN_SCOPE_INSUFFICIENT" => new CalendarProviderException("Connect Google again and allow Tasks.", needsSignIn: true),
				HttpStatusCode.Forbidden when reason is "SERVICE_DISABLED" or "SERVICE_NOT_ACTIVATED" => new CalendarProviderException("Turn on the \"Google Tasks API\" in the Google Cloud project of this server."),
				HttpStatusCode.NotFound or HttpStatusCode.Gone => new CalendarProviderException("This task is not in Google any more.", gone: true),
				_ => new CalendarProviderException(message ?? $"Google Tasks answered with {(int)response.StatusCode}."),
			};
		}
	}

	public async Task<TasksProbe> ProbeAsync(string token, CancellationToken ct)
	{
		using var client = http.CreateClient(CalendarProvider.HttpClientName);
		using var request = new HttpRequestMessage(HttpMethod.Get, $"{Api}/users/@me/lists?maxResults=1");
		request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
		try
		{
			using var response = await client.SendAsync(request, ct);
			return Read(response.StatusCode, await response.Content.ReadAsStringAsync(ct));
		}
		catch (HttpRequestException)
		{
			return new TasksProbe(TasksReady.Error, "Google Tasks cannot be reached now.", 0);
		}
		catch (OperationCanceledException) when (!ct.IsCancellationRequested)
		{
			return new TasksProbe(TasksReady.Error, "Google Tasks did not answer in time.", 0);
		}
	}

	/// <summary>Reads Google's answer. Kept apart so the different errors can be tested without a real account.</summary>
	public static TasksProbe Read(HttpStatusCode status, string body)
	{
		if ((int)status is >= 200 and < 300)
		{
			return new TasksProbe(TasksReady.Ok, "The Google Tasks API works for this account.", CountItems(body));
		}

		var (reason, message) = Error(body);
		var state = status switch
		{
			// The token is fine for the calendar but was not given the tasks permission.
			HttpStatusCode.Forbidden when reason is "ACCESS_TOKEN_SCOPE_INSUFFICIENT" => TasksReady.NeedsPermission,
			HttpStatusCode.Unauthorized => TasksReady.NeedsPermission,
			// The whole API is off for the project, whatever the token says.
			HttpStatusCode.Forbidden when reason is "SERVICE_DISABLED" or "SERVICE_NOT_ACTIVATED" => TasksReady.NotTurnedOn,
			_ => TasksReady.Error,
		};
		var detail = state switch
		{
			TasksReady.NeedsPermission => "Connect the Google account again and allow Tasks.",
			TasksReady.NotTurnedOn => "Turn on the \"Google Tasks API\" in the Google Cloud project of this server.",
			_ => message ?? $"Google answered with {(int)status}.",
		};
		return new TasksProbe(state, detail, 0);
	}

	/// <summary>Google puts the real cause in error.details[].reason; error.status is the fallback.</summary>
	private static (string? Reason, string? Message) Error(string body)
	{
		try
		{
			using var json = JsonDocument.Parse(body.Length == 0 ? "{}" : body);
			if (!json.RootElement.TryGetProperty("error", out var error) || error.ValueKind != JsonValueKind.Object)
			{
				return (null, null);
			}

			var message = error.TryGetProperty("message", out var m) && m.ValueKind == JsonValueKind.String ? m.GetString() : null;
			var reason = error.TryGetProperty("status", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null;
			if (error.TryGetProperty("details", out var details) && details.ValueKind == JsonValueKind.Array)
			{
				foreach (var detail in details.EnumerateArray())
				{
					if (detail.TryGetProperty("reason", out var r) && r.ValueKind == JsonValueKind.String)
					{
						reason = r.GetString();
						break;
					}
				}
			}

			return (reason, message);
		}
		catch (JsonException)
		{
			return (null, null);
		}
	}

	private static int CountItems(string body)
	{
		try
		{
			using var json = JsonDocument.Parse(body.Length == 0 ? "{}" : body);
			return json.RootElement.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array ? items.GetArrayLength() : 0;
		}
		catch (JsonException)
		{
			return 0;
		}
	}
}
