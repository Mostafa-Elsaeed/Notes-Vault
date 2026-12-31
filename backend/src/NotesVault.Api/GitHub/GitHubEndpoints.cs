using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Demo;
using NotesVault.Api.Preferences;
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
		var github = app.MapGroup("/api/vaults/{vaultId:guid}/github").RequireAuthorization().WithTags("GitHub sync").NotInDemo();

		github.MapGet("/", (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
			svc.GetLinkAsync(user.UserId(), vaultId, ct));

		github.MapPut("/", (Guid vaultId, GitHubLinkRequest body, ClaimsPrincipal user, GitHubSyncService svc,
			CancellationToken ct) => svc.SaveLinkAsync(user.UserId(), vaultId, body, ct));

		github.MapDelete("/", async (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
		{
			await svc.UnlinkAsync(user.UserId(), vaultId, ct);
			return Results.NoContent();
		});

		github.MapPost("/sync", (Guid vaultId, ClaimsPrincipal user, GitHubSyncService svc, CancellationToken ct) =>
			svc.SyncAsync(user.UserId(), vaultId, ct));

		return app;
	}
}

/// <summary>Runs the automatic syncs: every minute, each linked vault whose interval has passed is synced.</summary>
public class GitHubSyncScheduler(IServiceScopeFactory scopes, IConfiguration config, TimeProvider time,
	ILogger<GitHubSyncScheduler> logger) : PeriodicWorker(time, logger)
{
	protected override TimeSpan Interval => TimeSpan.FromMinutes(1);

	protected override bool Enabled => config.GetValue("GitHub:BackgroundSync", true);

	protected override async Task RunOnceAsync(CancellationToken ct)
	{
		List<Guid> due;
		await using (var scope = scopes.CreateAsyncScope())
		{
			if (!(await scope.ServiceProvider.GetRequiredService<ServerSettingsService>().GetAsync(ct)).GitHubSyncEnabled)
			{
				return;
			}

			var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
			var now = Time.GetUtcNow().UtcDateTime;
			var links = await db.GitHubLinks.AsNoTracking()
				.Where(l => l.IntervalMinutes > 0)
				.Select(l => new { l.VaultId, l.Vault!.OwnerId, l.IntervalMinutes, l.LastSyncAt })
				.ToListAsync(ct);
			var isOff = await db.WhoTurnedOffAsync(Features.GitHub, ct);
			due = links.Where(l => !isOff.Contains(l.OwnerId) && (l.LastSyncAt is null || l.LastSyncAt.Value.AddMinutes(l.IntervalMinutes) <= now))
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
