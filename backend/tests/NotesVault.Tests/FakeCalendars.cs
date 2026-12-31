using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.WebUtilities;

namespace NotesVault.Tests;

/// <summary>The parts of Google and Microsoft that connected calendars use: signing in, the list of calendars, and one list of events.</summary>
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

		if (request.Method != HttpMethod.Get)
		{
			Sent = string.IsNullOrEmpty(text) ? null : JsonNode.Parse(text);
			return request.Method == HttpMethod.Delete ? new HttpResponseMessage(HttpStatusCode.NoContent) : Json(new { id = "new" });
		}

		var list = url.AbsolutePath.EndsWith("/calendarList") || url.AbsolutePath.EndsWith("/me/calendars") ? Calendars : Events;
		return Json(new { items = list, value = list });
	}

	private static HttpResponseMessage Json(object body, HttpStatusCode status = HttpStatusCode.OK) => new(status) { Content = JsonContent.Create(body) };
}
