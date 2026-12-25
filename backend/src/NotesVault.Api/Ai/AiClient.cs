using System.Net;
using System.Net.Http.Headers;
using System.Net.ServerSentEvents;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;

namespace NotesVault.Api.Ai;

/// <summary>
/// Talks to the AI providers: Claude through Anthropic's SDK, everything else through the OpenAI chat protocol.
/// </summary>
public class AiClient(IHttpClientFactory http)
{
	public const string HttpClientName = "ai";

	private const int MaxOutputTokens = 64_000;

	/// <summary>Streams the answer's text. An answer that ends early is an error: half a rewrite must never look complete.</summary>
	public IAsyncEnumerable<string> StreamAsync(AiTarget target, AiPrompt prompt, CancellationToken ct) =>
		target.Provider == AiProviders.Anthropic ? StreamClaudeAsync(target, prompt, ct) : StreamOpenAiAsync(target, prompt, ct);

	public async Task<List<string>> ListModelsAsync(AiTarget target, CancellationToken ct)
	{
		if (target.Provider == AiProviders.Anthropic)
		{
			var page = await Claude(target).Models.List(cancellationToken: ct);
			return page.Items.Select(m => m.ID).ToList();
		}

		using var request = Request(HttpMethod.Get, target, "models");
		using var response = await http.CreateClient(HttpClientName).SendAsync(request, ct);
		await EnsureOkAsync(response, ct);
		using var body = await ReadJsonAsync(response, ct);
		if (!body.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
		{
			throw new AiException("The server did not return a list of models. Check its address.");
		}

		return data.EnumerateArray()
			.Select(m => m.TryGetProperty("id", out var id) ? id.GetString() : null)
			.OfType<string>()
			.Select(id => id.StartsWith("models/", StringComparison.Ordinal) ? id["models/".Length..] : id) // Gemini
			.Order(StringComparer.OrdinalIgnoreCase)
			.ToList();
	}

	/// <summary>What to tell the user about a failure; null when it is not the provider's.</summary>
	public static string? Describe(Exception e) => e switch
	{
		AiException => e.Message,
		AnthropicUnauthorizedException or AnthropicForbiddenException => Rejected,
		AnthropicRateLimitException => Busy,
		AnthropicNotFoundException => "The AI provider does not know this model. Choose another one in the settings.",
		Anthropic5xxException => "The AI provider has a problem right now. Try again later.",
		AnthropicApiException api => Problem(api.StatusCode, ErrorMessage(api.ResponseBody)),
		AnthropicIOException or HttpRequestException or IOException => "Could not reach the AI provider.",
		AnthropicServiceException => "The AI provider stopped in the middle of the answer. Try again.",
		TaskCanceledException => "The AI provider took too long to answer.",
		_ => null,
	};

	private const string Rejected = "The AI provider rejected the key. Check it in the settings.";
	private const string Busy = "The AI provider's limit was reached. Wait a moment and try again.";
	private const string CutOff = "The answer was cut off because it is too long. Ask for less, or select a smaller part of the note.";
	private const string Declined = "The AI declined this request.";

	// ---------- Claude ----------

	private AnthropicClient Claude(AiTarget target) => new()
	{
		ApiKey = target.ApiKey,
		BaseUrl = target.BaseUrl,
		HttpClient = http.CreateClient(HttpClientName),
	};

	/// <summary>Models that take an effort level and let another Claude model step in when their safety checks misfire.</summary>
	private static bool HasFallback(string model) =>
		model is "claude-opus-5-6" or "claude-opus-5-5" or "claude-opus-5" or "claude-sonnet-5-6" or "claude-sonnet-5-5"
			or "claude-fable-5-2" or "claude-fable-5-1";

	private async IAsyncEnumerable<string> StreamClaudeAsync(AiTarget target, AiPrompt prompt,
		[EnumeratorCancellation] CancellationToken ct)
	{
		var parameters = new MessageCreateParams
		{
			Model = target.Model,
			MaxTokens = MaxOutputTokens,
			System = prompt.System,
			Messages = prompt.Messages
				.Select((m, i) => m.Role != "user" ? new BetaAssistantMessageParam { Content = m.Content }
					: prompt.Picture is null || i < prompt.Messages.Count - 1
						? (BetaMessageParam)new BetaUserMessageParam { Content = m.Content }
						: new BetaUserMessageParam { Content = WithPicture(prompt.Picture, m.Content) })
				.ToList(),
		};
		if (HasFallback(target.Model))
		{
			parameters = parameters with
			{
				Betas = ["server-side-fallback-2026-07-01"],
				Fallbacks = new Default(),
				OutputConfig = new BetaOutputConfig { Effort = prompt.Thorough ? Effort.Medium : Effort.Low },
			};
		}

		string? stop = null;
		await foreach (var e in Claude(target).Beta.Messages.CreateStreaming(parameters, ct))
		{
			if (e.TryPickContentBlockDelta(out var block) && block.Delta.TryPickText(out var text))
			{
				yield return text.Text;
			}
			else if (e.TryPickDelta(out var message))
			{
				stop = message.Delta.StopReason?.Raw() ?? stop;
			}
		}

		EnsureComplete(stop, complete: "end_turn", cutOff: ["max_tokens", "model_context_window_exceeded"], declined: "refusal");
	}

	private static List<BetaContentBlockParam> WithPicture(byte[] png, string text) =>
	[
		new BetaImageBlockParam { Source = new BetaBase64ImageSource { MediaType = MediaType.ImagePng, Data = Convert.ToBase64String(png) } },
		new BetaTextBlockParam { Text = text },
	];

	// ---------- the OpenAI protocol ----------

	private async IAsyncEnumerable<string> StreamOpenAiAsync(AiTarget target, AiPrompt prompt,
		[EnumeratorCancellation] CancellationToken ct)
	{
		using var request = Request(HttpMethod.Post, target, "chat/completions");
		request.Content = JsonContent.Create(new
		{
			model = target.Model,
			stream = true,
			messages = prompt.Messages
				.Select((m, i) => new
				{
					role = m.Role,
					content = prompt.Picture is null || i < prompt.Messages.Count - 1 ? (object)m.Content : new object[]
					{
						new { type = "image_url", image_url = new { url = $"data:image/png;base64,{Convert.ToBase64String(prompt.Picture)}" } },
						new { type = "text", text = m.Content },
					},
				})
				.Prepend(new { role = "system", content = (object)prompt.System }),
		});
		using var response = await http.CreateClient(HttpClientName).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
		await EnsureOkAsync(response, ct);

		string? stop = null;
		await using var body = await response.Content.ReadAsStreamAsync(ct);
		await foreach (var item in SseParser.Create(body).EnumerateAsync(ct))
		{
			if (item.Data == "[DONE]")
			{
				break;
			}

			var (text, finish) = ReadChunk(item.Data);
			stop = finish ?? stop;
			if (!string.IsNullOrEmpty(text))
			{
				yield return text;
			}
		}

		EnsureComplete(stop, complete: "stop", cutOff: ["length"], declined: "content_filter");
	}

	private static (string? Text, string? Finish) ReadChunk(string data)
	{
		try
		{
			using var json = JsonDocument.Parse(data);
			if (json.RootElement.TryGetProperty("error", out _))
			{
				throw new AiException(Problem(null, ErrorMessage(data)));
			}

			// The last chunk may only carry usage numbers.
			if (!json.RootElement.TryGetProperty("choices", out var choices) || choices.ValueKind != JsonValueKind.Array
				|| choices.GetArrayLength() == 0)
			{
				return (null, null);
			}

			var choice = choices[0];
			var text = choice.TryGetProperty("delta", out var delta) && delta.ValueKind == JsonValueKind.Object ? Text(delta, "content") : null;
			return (text, Text(choice, "finish_reason"));
		}
		catch (JsonException)
		{
			throw new AiException("The AI server sent an answer this app does not understand.");
		}
	}

	private static HttpRequestMessage Request(HttpMethod method, AiTarget target, string path)
	{
		var request = new HttpRequestMessage(method, $"{target.BaseUrl}/{path}");
		if (!string.IsNullOrEmpty(target.ApiKey))
		{
			request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", target.ApiKey);
		}

		return request;
	}

	private static async Task EnsureOkAsync(HttpResponseMessage response, CancellationToken ct)
	{
		if (response.IsSuccessStatusCode)
		{
			return;
		}

		throw new AiException(response.StatusCode switch
		{
			HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => Rejected,
			HttpStatusCode.TooManyRequests => Busy,
			_ => Problem(response.StatusCode, ErrorMessage(await response.Content.ReadAsStringAsync(ct))),
		});
	}

	private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response, CancellationToken ct)
	{
		try
		{
			return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
		}
		catch (JsonException)
		{
			throw new AiException("The server's answer is not from an AI provider. Check its address.");
		}
	}

	// ---------- shared ----------

	private static void EnsureComplete(string? stop, string complete, string[] cutOff, string declined)
	{
		if (stop != complete)
		{
			throw new AiException(cutOff.Contains(stop) ? CutOff
				: stop == declined ? Declined
				: "The AI provider stopped in the middle of the answer. Try again.", final: cutOff.Contains(stop) || stop == declined);
		}
	}

	private static string Problem(HttpStatusCode? status, string? message) =>
		$"The AI provider returned an error{(status is null ? "" : $" ({(int)status})")}{(message is null ? "." : $": {message}")}";

	/// <summary>The message of a provider's JSON error. Anything else (an HTML page, say) is not passed on.</summary>
	private static string? ErrorMessage(string? body)
	{
		try
		{
			using var json = JsonDocument.Parse(body ?? "");
			var root = json.RootElement.ValueKind == JsonValueKind.Array && json.RootElement.GetArrayLength() > 0
				? json.RootElement[0] // Gemini wraps errors in a list
				: json.RootElement;
			if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("error", out var error))
			{
				return null;
			}

			var message = error.ValueKind == JsonValueKind.String ? error.GetString() : Text(error, "message");
			return message is { Length: > 300 } ? message[..300] + "…" : message;
		}
		catch (JsonException)
		{
			return null;
		}
	}

	private static string? Text(JsonElement parent, string name) =>
		parent.ValueKind == JsonValueKind.Object && parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
			? value.GetString()
			: null;
}
