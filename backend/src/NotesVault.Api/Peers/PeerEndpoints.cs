using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

public static class PeerEndpoints
{
	public static IServiceCollection AddPeerSync(this IServiceCollection services)
	{
		services.AddHttpClient(PeerClients.HttpClientName, client => client.Timeout = TimeSpan.FromMinutes(5));
		services.AddScoped<PeerFeed>();
		services.AddScoped<PeerApplier>();
		services.AddScoped<PeerBases>();
		services.AddScoped<PeerIdentity>();
		services.AddScoped<PeerClients>();
		services.AddScoped<PeerLinkService>();
		services.AddScoped<PeerResponder>();
		services.AddScoped<PeerSyncService>();
		services.AddScoped<KeptFileService>();
		services.AddSingleton<PeerRequests>();
		services.AddSingleton<PeerSyncJobs>();
		services.AddHostedService<PeerSyncScheduler>();
		return services;
	}

	public static IEndpointRouteBuilder MapPeerEndpoints(this IEndpointRouteBuilder app)
	{
		// What linked servers call. A key issued on this server is the only way in; it gives full access to all data.
		var peer = app.MapGroup("/api/peer").AllowAnonymous().WithTags("Server sync (server to server)");

		peer.MapPost("/hello", ([AsParameters] PeerCall call) =>
			call.AnswerAsync<PeerHello, PeerHello>((link, caller) => call.Responder.GreetAsync(link, caller, call.Ct)));

		peer.MapGet("/changes", (PeerTable table, long since, bool? all, [AsParameters] PeerCall call) =>
			call.AnswerAsync(link => call.Responder.ChangesAsync(link, table, since, all == true, call.Ct)));

		peer.MapPost("/apply", ([AsParameters] PeerCall call) =>
			call.AnswerAsync<PeerApplyRequest, PeerApplyResponse>((link, body) => call.Responder.ReceiveAsync(link, body, call.Ct)))
			.WithMetadata(new RequestSizeLimitAttribute(256L * 1024 * 1024)); // a page can carry one large attachment

		peer.MapGet("/entry", (Guid id, [AsParameters] PeerCall call) =>
			call.AnswerAsync(link => call.Responder.EntryAsync(link, id, call.Ct)));

		peer.MapPost("/finish", ([AsParameters] PeerCall call) =>
			call.AnswerAsync<PeerFinishRequest, PeerApplyResponse>((link, body) => call.Responder.FinishAsync(link, body, call.Ct)));

		peer.MapPost("/news", ([AsParameters] PeerCall call) =>
			call.AnswerAsync<PeerNewsRequest, PeerNews>((link, body) => call.Responder.TellNewsAsync(link, body, call.Ct)));

		// The admin panel's "Servers" section.
		var admin = app.MapGroup("/api/admin/peers").RequireAuthorization(Roles.AdminPolicy).WithTags("Admin");

		admin.MapGet("/", (ClaimsPrincipal user, PeerLinkService svc, CancellationToken ct) =>
			svc.OverviewAsync(ct, user.UserId()));

		admin.MapPut("/name", (ServerNameRequest body, PeerLinkService svc, CancellationToken ct) =>
			svc.RenameServerAsync(body.Name, ct));

		admin.MapPost("/keys", (CreateKeyRequest body, PeerLinkService svc, CancellationToken ct) =>
			svc.CreateKeyAsync(body.Name, ct));

		admin.MapPost("/connect", (ConnectRequest body, PeerLinkService svc, CancellationToken ct) =>
			svc.ConnectAsync(body, ct));

		admin.MapPatch("/{id:guid}", (Guid id, UpdatePeerRequest body, PeerLinkService svc, CancellationToken ct) =>
			svc.UpdateAsync(id, body, ct));

		admin.MapDelete("/{id:guid}", async (Guid id, PeerLinkService svc, CancellationToken ct) =>
		{
			await svc.DeleteAsync(id, ct);
			return Results.NoContent();
		});

		admin.MapPost("/{id:guid}/sync", (Guid id, PeerSyncService svc, CancellationToken ct) => svc.SyncAsync(id, ct));

		// For the app: a first sync can take minutes, longer than web proxies let a request wait.
		admin.MapPost("/{id:guid}/sync/start", async (Guid id, PeerLinkService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) => Results.Accepted(value: await svc.IsIncomingAsync(id, ct) ? requests.Ask(id) : jobs.Start(id)));
		admin.MapPost("/{id:guid}/revert", async (Guid id, PeerLinkService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) =>
		{
			await svc.EnsureReceivesAsync(id, ct);
			return Results.Accepted(value: await svc.IsIncomingAsync(id, ct) ? requests.Ask(id, revert: true) : jobs.Start(id, revert: true));
		});
		admin.MapGet("/{id:guid}/sync/status", async (Guid id, PeerLinkService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) => await svc.IsIncomingAsync(id, ct) ? requests.Status(id) : jobs.Status(id));

		app.MapKeptFiles();
		return app;
	}
}

/// <summary>A request of a linked server. Only the key of a link gets an answer, and only while server sync is on.</summary>
public record struct PeerCall(HttpRequest Request, PeerIdentity Server, PeerResponder Responder, CancellationToken Ct)
{
	public readonly async Task<IResult> AnswerAsync<T>(Func<PeerLink, Task<T>> answer)
	{
		if (!await Server.EnabledAsync(Ct))
		{
			return PeerIdentity.TurnedOff();
		}

		return await Responder.AuthenticateAsync(Request, Ct) is { } link ? Results.Ok(await answer(link)) : Results.Unauthorized();
	}

	/// <summary>With something that was sent. It can be large, so it is read only once the key has been checked: as a parameter of the
	/// endpoint it would be read before.</summary>
	public readonly Task<IResult> AnswerAsync<TBody, T>(Func<PeerLink, TBody, Task<T>> answer)
	{
		var (request, ct) = (Request, Ct);
		return AnswerAsync(async link => await answer(link, await ReadAsync<TBody>(request, ct)));
	}

	private static async Task<TBody> ReadAsync<TBody>(HttpRequest request, CancellationToken ct)
	{
		try
		{
			if (request.HasJsonContentType() && await request.ReadFromJsonAsync<TBody>(ct) is { } body)
			{
				return body;
			}
		}
		catch (JsonException)
		{
			// reported below
		}

		throw new VaultException(VaultError.BadRequest, "The request of the linked server could not be read.");
	}
}

/// <summary>Every few seconds, asks linked servers for news and syncs each outgoing link whose interval has passed.</summary>
public class PeerSyncScheduler(IServiceScopeFactory scopes, IConfiguration config, TimeProvider time,
	ILogger<PeerSyncScheduler> logger) : PeriodicWorker(time, logger)
{
	private DateTimeOffset _purged = DateTimeOffset.MinValue;

	protected override TimeSpan Interval => TimeSpan.FromSeconds(20);

	protected override bool Enabled => config.GetValue("Peers:BackgroundSync", true);

	protected override async Task RunOnceAsync(CancellationToken ct)
	{
		if (Time.GetUtcNow() - _purged > TimeSpan.FromHours(1))
		{
			_purged = Time.GetUtcNow();
			await using var scope = scopes.CreateAsyncScope();
			await scope.ServiceProvider.GetRequiredService<KeptFileService>().PurgeAsync(ct);
		}

		await RunDueSyncsAsync(ct);
	}

	private async Task RunDueSyncsAsync(CancellationToken ct)
	{
		List<Guid> due, asking;
		await using (var scope = scopes.CreateAsyncScope())
		{
			if (!await scope.ServiceProvider.GetRequiredService<PeerIdentity>().EnabledAsync(ct))
			{
				return;
			}

			var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
			var now = Time.GetUtcNow().UtcDateTime;
			var links = await db.PeerLinks.AsNoTracking()
				.Where(l => l.Direction == PeerDirection.Outgoing)
				.Select(l => new { l.Id, l.IntervalMinutes, l.LastSyncAt })
				.ToListAsync(ct);
			asking = links.Select(l => l.Id).ToList();
			due = links.Where(l => l.IntervalMinutes > 0).Where(l => l.LastSyncAt is null || l.LastSyncAt.Value.AddMinutes(l.IntervalMinutes) <= now)
				.Select(l => l.Id).ToList();
		}

		foreach (var id in asking)
		{
			await using var scope = scopes.CreateAsyncScope();
			if (await scope.ServiceProvider.GetRequiredService<PeerSyncService>().AskNewsAsync(id, ct))
			{
				due.Remove(id); // it was synced just now
			}
		}

		foreach (var id in due)
		{
			await using var scope = scopes.CreateAsyncScope();
			try
			{
				await scope.ServiceProvider.GetRequiredService<PeerSyncService>().SyncAsync(id, ct);
			}
			catch (Vaults.VaultException e)
			{
				logger.LogInformation("Scheduled sync with linked server {Id} failed: {Message}", id, e.Message);
			}
		}
	}
}
