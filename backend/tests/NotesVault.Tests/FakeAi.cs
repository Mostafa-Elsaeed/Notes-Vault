using System.Net;
using System.Text;

namespace NotesVault.Tests;

/// <summary>Stands in for every AI provider: records requests and answers with whatever the test set.</summary>
public class FakeAi : HttpMessageHandler
{
	public record Call(string Url, string? Key, string Body);

	public List<Call> Calls { get; } = [];

	public Func<Call, HttpResponseMessage> Answer { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.NotFound);

	public static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
		new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

	private static HttpResponseMessage Events(IEnumerable<string> events) =>
		new(HttpStatusCode.OK) { Content = new StringContent(string.Concat(events.Select(e => e + "\n\n")), Encoding.UTF8, "text/event-stream") };

	/// <summary>A streamed answer in the OpenAI protocol; a null finish reason is a connection that broke off.</summary>
	public static HttpResponseMessage OpenAi(string? finish, params string[] parts)
	{
		var events = parts.Select(p => $$"""data: {"choices":[{"delta":{"content":"{{p}}"},"finish_reason":null}]}""").ToList();
		if (finish is not null)
		{
			events.Add($$"""data: {"choices":[{"delta":{},"finish_reason":"{{finish}}"}]}""");
			events.Add("""data: {"choices":[],"usage":{"total_tokens":5}}""");
			events.Add("data: [DONE]");
		}

		return Events(events);
	}

	/// <summary>A streamed answer of Anthropic's Messages API.</summary>
	public static HttpResponseMessage Claude(string stop, params string[] parts)
	{
		const string usage = """{"input_tokens":1,"output_tokens":1,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}""";
		var events = new List<string>
		{
			$$$"""
			event: message_start
			data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{{{usage}}}}}
			""",
			"""
			event: content_block_start
			data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}
			""",
		};
		events.AddRange(parts.Select(p => $$$"""
			event: content_block_delta
			data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"{{{p}}}"}}
			"""));
		events.Add("""
			event: content_block_stop
			data: {"type":"content_block_stop","index":0}
			""");
		events.Add($$"""
			event: message_delta
			data: {"type":"message_delta","delta":{"stop_reason":"{{stop}}","stop_sequence":null},"usage":{{usage}}}
			""");
		events.Add("""
			event: message_stop
			data: {"type":"message_stop"}
			""");
		return Events(events);
	}

	protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
	{
		var key = request.Headers.TryGetValues("x-api-key", out var values) ? values.Single() : request.Headers.Authorization?.Parameter;
		var call = new Call(request.RequestUri!.ToString(), key, request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct));
		lock (Calls)
		{
			Calls.Add(call);
		}

		return Answer(call);
	}
}
