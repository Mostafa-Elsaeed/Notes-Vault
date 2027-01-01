using System.Net;
using System.Net.Http.Headers;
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
public class GoogleTasks(IHttpClientFactory http)
{
	private const string Api = "https://tasks.googleapis.com/tasks/v1";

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
