using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using NotesVault.Api.Admin;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Ai;

public static class AiEndpoints
{
	public const int RunsPerMinute = 20;

	private const string RunPolicy = "ai-run";

	/// <summary>The web server in front drops a connection that is silent for 30 seconds; models can think longer.</summary>
	private static readonly TimeSpan KeepAlive = TimeSpan.FromSeconds(10);

	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
	{
		DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
	};

	public static IServiceCollection AddAi(this IServiceCollection services)
	{
		services.AddHttpClient(AiClient.HttpClientName, client => client.Timeout = TimeSpan.FromMinutes(10))
			// Following a redirect would hand the note to an address nobody chose.
			.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
			{
				AllowAutoRedirect = false,
				ConnectTimeout = TimeSpan.FromSeconds(15),
			});
		services.AddScoped<AiService>();
		services.AddSingleton<AiClient>();
		services.AddPerMinuteLimit(RunPolicy, RunsPerMinute);
		return services;
	}

	public static IEndpointRouteBuilder MapAiEndpoints(this IEndpointRouteBuilder app)
	{
		var ai = app.MapGroup("/api/ai").RequireAuthorization().WithTags("AI").NotInDemo();

		ai.MapGet("/", (ClaimsPrincipal user, AiService svc, CancellationToken ct) => svc.GetStatusAsync(VaultEndpoints.UserId(user), ct));

		ai.MapPut("/connection", (AiConnectionRequest body, ClaimsPrincipal user, AiService svc, CancellationToken ct) =>
			svc.SaveAsync(VaultEndpoints.UserId(user), body, ct));

		ai.MapDelete("/connection", async (ClaimsPrincipal user, AiService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(VaultEndpoints.UserId(user), ct);
			return Results.NoContent();
		});

		ai.MapPut("/handwriting", async (AiHandwritingRequest body, ClaimsPrincipal user, AiService svc, CancellationToken ct) =>
		{
			await svc.SetReadHandwritingAsync(VaultEndpoints.UserId(user), body.On, ct);
			return Results.NoContent();
		});

		ai.MapPost("/models", (AiConnectionRequest body, ClaimsPrincipal user, AiService svc, AiClient client, CancellationToken ct) =>
			ModelsAsync(VaultEndpoints.UserId(user), body, svc, client, ct));

		ai.MapPost("/run", (AiRunRequest body, HttpContext http, AiService svc, AiClient client, ILogger<AiClient> log) =>
			StreamAsync(AiPrompts.Build(body), http, svc, client, log)).RequireRateLimiting(RunPolicy);

		ai.MapPost("/chat", async (AiChatRequest body, HttpContext http, AiService svc, AiClient client, ServerSettingsService settings,
				ILogger<AiClient> log) =>
			{
				var mayAct = body.Agent is not null && await settings.IsOnAsync(Features.Agent, http.RequestAborted);
				await StreamAsync(AiPrompts.BuildChat(mayAct ? body : body with { Agent = null }), http, svc, client, log);
			}).RequireRateLimiting(RunPolicy).RequireFeature(Features.Chat);

		ai.MapPost("/board", (AiBoardRequest body, HttpContext http, AiService svc, AiClient client, ILogger<AiClient> log) =>
			StreamAsync(AiPrompts.BuildBoard(body), http, svc, client, log)).RequireRateLimiting(RunPolicy).RequireFeature(Features.BoardAi);

		var admin = app.MapGroup("/api/admin/ai").RequireAuthorization(Roles.AdminPolicy).WithTags("AI");

		admin.MapGet("/", (AiService svc, CancellationToken ct) => svc.GetAdminAsync(ct));

		admin.MapPut("/", (AiAdminRequest body, AiService svc, CancellationToken ct) => svc.UpdateAdminAsync(body, ct));

		admin.MapPut("/connection", (AiConnectionRequest body, AiService svc, CancellationToken ct) => svc.SaveAsync(null, body, ct));

		admin.MapDelete("/connection", async (AiService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(null, ct);
			return Results.NoContent();
		});

		admin.MapPost("/models", (AiConnectionRequest body, AiService svc, AiClient client, CancellationToken ct) =>
			ModelsAsync(null, body, svc, client, ct));

		return app;
	}

	/// <summary>Lists a provider's models, which also shows whether the key and address work.</summary>
	private static async Task<IResult> ModelsAsync(Guid? userId, AiConnectionRequest body, AiService svc, AiClient client, CancellationToken ct)
	{
		var target = await svc.ResolveAsync(userId, body, ct);
		try
		{
			return Results.Ok(await client.ListModelsAsync(target, ct));
		}
		catch (Exception e) when (!ct.IsCancellationRequested && AiClient.Describe(e) is not null)
		{
			return Results.Problem(AiClient.Describe(e), statusCode: StatusCodes.Status502BadGateway);
		}
	}

	/// <summary>Answers with one JSON object per line: pieces of text, then "done" or an error.</summary>
	/// <param name="finish">Gets the whole answer before "done" is sent; null when the AI will never answer this.</param>
	public static async Task StreamAsync(AiPrompt prompt, HttpContext http, AiService svc, AiClient client, ILogger<AiClient> log,
		Func<string?, Task>? finish = null)
	{
		var ct = http.RequestAborted;
		var target = await svc.GetTargetAsync(VaultEndpoints.UserId(http.User), ct);

		http.Response.ContentType = "application/x-ndjson";
		http.Response.Headers.CacheControl = "no-store, no-transform"; // no-transform: compressing would hold the text back
		http.Response.Headers["X-Accel-Buffering"] = "no"; // the same for nginx

		async Task WriteAsync(AiChunk? chunk)
		{
			await http.Response.WriteAsync((chunk is null ? "" : JsonSerializer.Serialize(chunk, Json)) + "\n", ct);
			await http.Response.Body.FlushAsync(ct);
		}

		try
		{
			var answer = new StringBuilder();
			try
			{
				await foreach (var text in WithKeepAliveAsync(client.StreamAsync(target, prompt, ct), ct))
				{
					answer.Append(text);
					await WriteAsync(text is null ? null : new AiChunk(Text: text));
				}

				await (finish?.Invoke(answer.ToString()) ?? Task.CompletedTask);
			}
			catch (AiException e) when (e.Final && finish is not null)
			{
				await finish(null);
			}

			await WriteAsync(new AiChunk(Done: true));
		}
		catch (Exception) when (ct.IsCancellationRequested)
		{
			// The user pressed stop or left.
		}
		catch (Exception e)
		{
			var message = AiClient.Describe(e) ?? (e as VaultException)?.Message;
			if (message is null)
			{
				log.LogError(e, "AI request failed");
			}

			await WriteAsync(new AiChunk(Error: message ?? "The AI request failed."));
		}
	}

	/// <summary>Adds a null whenever nothing has come for a while.</summary>
	private static async IAsyncEnumerable<string?> WithKeepAliveAsync(IAsyncEnumerable<string> source,
		[System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
	{
		var items = source.GetAsyncEnumerator(ct);
		var next = items.MoveNextAsync().AsTask();
		try
		{
			while (true)
			{
				while (await Task.WhenAny(next, Task.Delay(KeepAlive, ct)) != next)
				{
					ct.ThrowIfCancellationRequested();
					yield return null;
				}

				if (!await next)
				{
					yield break;
				}

				yield return items.Current;
				next = items.MoveNextAsync().AsTask();
			}
		}
		finally
		{
			// An enumerator must not be disposed while it is still moving.
			await next.ContinueWith(_ => { }, TaskScheduler.Default);
			await items.DisposeAsync();
		}
	}
}
