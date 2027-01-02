using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;

namespace NotesVault.Tests;

/// <summary>The parts of Google and Microsoft that connected calendars use: signing in, the list of calendars and events, and Google Tasks.</summary>
public class FakeCalendars
{
	public const string Secret = "app-secret";

	/// <summary>What was asked, as "PATCH calendars/…", in order. Without the questions for tokens.</summary>
	public List<string> Asked { get; } = [];

	/// <summary>The last body that was sent.</summary>
	public JsonNode? Sent { get; private set; }

	/// <summary>The last form that was sent for a token.</summary>
	public Dictionary<string, string> Form { get; private set; } = [];

	public string Scope { get; set; } = "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events https://graph.microsoft.com/Calendars.ReadWrite";

	/// <summary>The person has taken the permission back.</summary>
	public bool IsRevoked { get; set; }

	/// <summary>For the next questions that are not about tokens.</summary>
	public HttpStatusCode? Fails { get; set; }

	public JsonArray Events { get; set; } = [];
	public JsonArray Calendars { get; set; } = [];
	public int Tokens { get; private set; }

	// Google Tasks, as a small store so task sync can be tested both ways.
	private readonly List<JsonObject> _taskLists = [];
	private readonly Dictionary<string, List<JsonObject>> _tasks = [];
	private int _ids;

	/// <summary>The id of the task list with a title, when it has been made.</summary>
	public string? TaskListId(string title) => _taskLists.FirstOrDefault(l => (string?)l["title"] == title)?["id"]?.GetValue<string>();

	/// <summary>The tasks a list holds now, for checking what sync wrote.</summary>
	public IReadOnlyList<JsonObject> TasksIn(string listId) => _tasks.TryGetValue(listId, out var list) ? list : [];

	/// <summary>Puts a task into a list as if it were made at Google. @returns its id.</summary>
	public string GiveTask(string listId, string title, string due, bool done = false)
	{
		var task = new JsonObject
		{
			["id"] = $"g{++_ids}",
			["title"] = title,
			["due"] = $"{due}T00:00:00.000Z",
			["status"] = done ? "completed" : "needsAction",
		};
		_tasks.TryAdd(listId, []);
		_tasks[listId].Add(task);
		return task["id"]!.GetValue<string>();
	}

	public void DropTask(string listId, string id) => _tasks.GetValueOrDefault(listId)?.RemoveAll(t => (string?)t["id"] == id);

	public HttpResponseMessage Answer(HttpRequestMessage request)
	{
		var url = request.RequestUri!;
		var text = request.Content?.ReadAsStringAsync().Result;
		if (url.AbsolutePath.EndsWith("/token"))
		{
			Form = QueryHelpers.ParseQuery(text).ToDictionary(p => p.Key, p => p.Value.ToString());
			return IsRevoked || Form["client_secret"] != Secret
				? Json(new { error = IsRevoked ? "invalid_grant" : "invalid_client" }, HttpStatusCode.BadRequest)
				: Json(new { access_token = $"access-{++Tokens}", expires_in = 3600, refresh_token = $"refresh-{Tokens}", scope = Scope });
		}

		lock (Asked)
		{
			Asked.Add($"{request.Method} {url.Host}{url.PathAndQuery}");
		}

		if (url.AbsolutePath.EndsWith("/revoke"))
		{
			return Json(new { });
		}

		if (Fails is { } status)
		{
			return Json(new { error = new { message = "Not now" } }, status);
		}

		if (request.Headers.Authorization?.Parameter?.StartsWith("access-") != true)
		{
			return Json(new { }, HttpStatusCode.Unauthorized);
		}

		if (url.Host == "tasks.googleapis.com")
		{
			return Tasks(request, url, text);
		}

		if (request.Method != HttpMethod.Get)
		{
			Sent = string.IsNullOrEmpty(text) ? null : JsonNode.Parse(text);
			return request.Method == HttpMethod.Delete ? new HttpResponseMessage(HttpStatusCode.NoContent) : Json(new { id = "new" });
		}

		var list = url.AbsolutePath.EndsWith("/calendarList") || url.AbsolutePath.EndsWith("/me/calendars") ? Calendars : Events;
		return Json(new { items = list, value = list });
	}

	private HttpResponseMessage Tasks(HttpRequestMessage request, Uri url, string? text)
	{
		var body = string.IsNullOrEmpty(text) ? null : JsonNode.Parse(text);
		if (request.Method != HttpMethod.Get)
		{
			Sent = body;
		}

		var parts = url.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries); // tasks v1 ...
		// /tasks/v1/users/@me/lists
		if (url.AbsolutePath.EndsWith("/users/@me/lists"))
		{
			if (request.Method == HttpMethod.Post)
			{
				var made = new JsonObject { ["id"] = $"list{++_ids}", ["title"] = (string?)body?["title"] ?? "" };
				_taskLists.Add(made);
				return Json(made);
			}

			return Json(new { items = new JsonArray(_taskLists.Select(l => l.DeepClone()).ToArray()) });
		}

		// /tasks/v1/lists/{list}/tasks[/{id}]
		var listAt = Array.IndexOf(parts, "lists");
		var listId = Uri.UnescapeDataString(parts[listAt + 1]);
		_tasks.TryAdd(listId, []);
		var store = _tasks[listId];
		var hasId = parts.Length > listAt + 3;
		if (!hasId)
		{
			if (request.Method == HttpMethod.Post)
			{
				var made = new JsonObject
				{
					["id"] = $"g{++_ids}",
					["title"] = (string?)body?["title"] ?? "",
					["due"] = (string?)body?["due"],
					["status"] = (string?)body?["status"] ?? "needsAction",
				};
				store.Add(made);
				return Json(made);
			}

			return Json(new { items = new JsonArray(store.Select(t => t.DeepClone()).ToArray()) });
		}

		var id = Uri.UnescapeDataString(parts[listAt + 3]);
		var task = store.FirstOrDefault(t => (string?)t["id"] == id);
		if (task is null)
		{
			return Json(new { error = new { status = "NOT_FOUND" } }, HttpStatusCode.NotFound);
		}

		if (request.Method == HttpMethod.Delete)
		{
			store.Remove(task);
			return new HttpResponseMessage(HttpStatusCode.NoContent);
		}

		foreach (var field in new[] { "title", "due", "status" })
		{
			if (body?[field] is { } value)
			{
				task[field] = value.DeepClone();
			}
		}

		return Json(task.DeepClone());
	}

	private static HttpResponseMessage Json(object body, HttpStatusCode status = HttpStatusCode.OK) => new(status) { Content = JsonContent.Create(body) };
}
