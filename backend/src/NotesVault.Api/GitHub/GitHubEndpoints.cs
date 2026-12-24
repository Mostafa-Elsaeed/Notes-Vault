using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.GitHub;

public static class GitHubEndpoints
{
	public static IServiceCollection AddGitHubSync(this IServiceCollection services)
	{
		services.AddHttpClient(GitHubClient.HttpClientName, (sp, client) =>
			GitHubClient.Configure(client, sp.GetRequiredService<IConfiguration>()));
		services.AddScoped<GitHubSyncService>();
		services.AddHostedService<GitHubSyncScheduler>();
		return services;
	}

	public static IEndpointRouteBuilder MapGitHubEndpoints(this IEndpointRouteBuilder app)
	{
		var github = app.MapGroup("/api/vaults/{vaultId:guid}/github").RequireAuthorization().WithTags("GitHub sync");

		github.MapGet("/", (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
			svc.GetLinkAsync(VaultEndpoints.UserId(user), vaultId, ct));

		github.MapPut("/", (Guid vaultId, GitHubLinkRequest body, ClaimsPrincipal user, GitHubSyncService svc,
			CancellationToken ct) => svc.SaveLinkAsync(VaultEndpoints.UserId(user), vaultId, body, ct));

		github.MapDelete("/", async (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
		{
			await svc.UnlinkAsync(VaultEndpoints.UserId(user), vaultId, ct);
			return Results.NoContent();
		});

		github.MapPost("/sync", (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
			svc.SyncAsync(VaultEndpoints.UserId(user), vaultId, ct));

		return app;
	}
}

/// <summary>Runs the automatic syncs: every minute, each linked vault whose interval has passed is synced.</summary>
public class GitHubSyncScheduler(IServiceScopeFactory scopes, IConfiguration config, TimeProvider time,
	ILogger<GitHubSyncScheduler> logger) : BackgroundService
{
	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		if (!config.GetValue("GitHub:BackgroundSync", true))
		{
			return;
		}

		using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), time);
		while (await timer.WaitForNextTickAsync(stoppingToken))
		{
			try
			{
				await RunDueSyncsAsync(stoppingToken);
			}
			catch (Exception e) when (e is not OperationCanceledException)
			{
				logger.LogError(e, "Scheduled GitHub sync failed");
			}
		}
	}

	private async Task RunDueSyncsAsync(CancellationToken ct)
	{
		List<Guid> due;
		await using (var scope = scopes.CreateAsyncScope())
		{
			if (!(await scope.ServiceProvider.GetRequiredService<ServerSettingsService>().GetAsync(ct)).GitHubSyncEnabled)
			{
				return;
			}

			var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
			var now = time.GetUtcNow().UtcDateTime;
			var links = await db.GitHubLinks.AsNoTracking()
				.Where(l => l.IntervalMinutes > 0)
				.Select(l => new { l.VaultId, l.IntervalMinutes, l.LastSyncAt })
				.ToListAsync(ct);
			due = links.Where(l => l.LastSyncAt is null || l.LastSyncAt.Value.AddMinutes(l.IntervalMinutes) <= now)
				.Select(l => l.VaultId)
				.ToList();
		}

		foreach (var vaultId in due)
		{
			// A fresh scope (and DbContext) per vault, so one failure does not affect the others.
			await using var scope = scopes.CreateAsyncScope();
			try
			{
				await scope.ServiceProvider.GetRequiredService<GitHubSyncService>().SyncVaultAsync(vaultId, ct);
			}
			catch (VaultException)
			{
				// Already recorded on the link and logged.
			}
		}
	}
}
