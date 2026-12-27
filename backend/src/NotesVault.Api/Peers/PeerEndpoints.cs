using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

public static class PeerEndpoints
{
	public static IServiceCollection AddPeerSync(this IServiceCollection services)
	{
		services.AddHttpClient(PeerSyncService.HttpClientName, client => client.Timeout = TimeSpan.FromMinutes(5));
		services.AddScoped<PeerFeed>();
		services.AddScoped<PeerApplier>();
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

		peer.MapPost("/hello", async (PeerHello caller, HttpRequest request, PeerSyncService svc, CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.GreetAsync(link, caller, ct))
				: Results.Unauthorized());

		peer.MapGet("/changes", async (PeerTable table, long since, bool? all, HttpRequest request, PeerSyncService svc,
			CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.ChangesAsync(link, table, since, all == true, ct))
				: Results.Unauthorized());

		peer.MapPost("/apply", async (PeerApplyRequest body, HttpRequest request, PeerSyncService svc, CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.ReceiveAsync(link, body, ct))
				: Results.Unauthorized())
			.WithMetadata(new RequestSizeLimitAttribute(256L * 1024 * 1024)); // a page can carry one large attachment

		peer.MapGet("/entry", async (Guid id, HttpRequest request, PeerSyncService svc, CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.EntryAsync(link, id, ct))
				: Results.Unauthorized());

		peer.MapPost("/finish", async (PeerFinishRequest body, HttpRequest request, PeerSyncService svc, CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.FinishAsync(link, body, ct))
				: Results.Unauthorized());

		peer.MapPost("/news", async (PeerNewsRequest body, HttpRequest request, PeerSyncService svc, CancellationToken ct) =>
			!await svc.EnabledAsync(ct)
				? PeerSyncService.TurnedOff()
				: await svc.AuthenticateAsync(request, ct) is { } link
				? Results.Ok(await svc.TellNewsAsync(link, body, ct))
				: Results.Unauthorized());

		// The admin panel's "Servers" section.
		var admin = app.MapGroup("/api/admin/peers").RequireAuthorization(Roles.AdminPolicy).WithTags("Admin");

		admin.MapGet("/", (ClaimsPrincipal user, PeerSyncService svc, CancellationToken ct) =>
			svc.OverviewAsync(ct, Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!)));

		admin.MapPut("/name", (ServerNameRequest body, PeerSyncService svc, CancellationToken ct) =>
			svc.RenameServerAsync(body.Name, ct));

		admin.MapPost("/keys", (CreateKeyRequest body, PeerSyncService svc, CancellationToken ct) =>
			svc.CreateKeyAsync(body.Name, ct));

		admin.MapPost("/connect", (ConnectRequest body, PeerSyncService svc, CancellationToken ct) =>
			svc.ConnectAsync(body, ct));

		admin.MapPatch("/{id:guid}", (Guid id, UpdatePeerRequest body, PeerSyncService svc, CancellationToken ct) =>
			svc.UpdateAsync(id, body, ct));

		admin.MapDelete("/{id:guid}", async (Guid id, PeerSyncService svc, CancellationToken ct) =>
		{
			await svc.DeleteAsync(id, ct);
			return Results.NoContent();
		});

		admin.MapPost("/{id:guid}/sync", (Guid id, PeerSyncService svc, CancellationToken ct) => svc.SyncAsync(id, ct));

		// For the app: a first sync can take minutes, longer than web proxies let a request wait.
		admin.MapPost("/{id:guid}/sync/start", async (Guid id, PeerSyncService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) => Results.Accepted(value: await svc.IsIncomingAsync(id, ct) ? requests.Ask(id) : jobs.Start(id)));
		admin.MapPost("/{id:guid}/revert", async (Guid id, PeerSyncService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) =>
		{
			await svc.EnsureReceivesAsync(id, ct);
			return Results.Accepted(value: await svc.IsIncomingAsync(id, ct) ? requests.Ask(id, revert: true) : jobs.Start(id, revert: true));
		});
		admin.MapGet("/{id:guid}/sync/status", async (Guid id, PeerSyncService svc, PeerSyncJobs jobs, PeerRequests requests,
			CancellationToken ct) => await svc.IsIncomingAsync(id, ct) ? requests.Status(id) : jobs.Status(id));

		app.MapKeptFiles();
		return app;
	}
}

/// <summary>Every few seconds, asks linked servers for news and syncs each outgoing link whose interval has passed.</summary>
public class PeerSyncScheduler(IServiceScopeFactory scopes, IConfiguration config, TimeProvider time,
	ILogger<PeerSyncScheduler> logger) : BackgroundService
{
	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		if (!config.GetValue("Peers:BackgroundSync", true))
		{
			return;
		}

		var purged = DateTimeOffset.MinValue;
		using var timer = new PeriodicTimer(TimeSpan.FromSeconds(20), time);
		while (await timer.WaitForNextTickAsync(stoppingToken))
		{
			try
			{
				if (time.GetUtcNow() - purged > TimeSpan.FromHours(1))
				{
					purged = time.GetUtcNow();
					await using var scope = scopes.CreateAsyncScope();
					await scope.ServiceProvider.GetRequiredService<KeptFileService>().PurgeAsync(stoppingToken);
				}

				await RunDueSyncsAsync(stoppingToken);
			}
			catch (Exception e) when (e is not OperationCanceledException)
			{
				logger.LogError(e, "Scheduled server sync failed");
			}
		}
	}

	private async Task RunDueSyncsAsync(CancellationToken ct)
	{
		List<Guid> due, asking;
		await using (var scope = scopes.CreateAsyncScope())
		{
			if (!await scope.ServiceProvider.GetRequiredService<PeerSyncService>().EnabledAsync(ct))
			{
				return;
			}

			var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
			var now = time.GetUtcNow().UtcDateTime;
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
