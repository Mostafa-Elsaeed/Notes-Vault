using System.Collections.Concurrent;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Peers;

/// <summary>Runs syncs that an admin started, apart from the request that started them.</summary>
public class PeerSyncJobs(IServiceScopeFactory scopes, IHostApplicationLifetime lifetime, ILogger<PeerSyncJobs> logger)
{
	private readonly ConcurrentDictionary<Guid, PeerSyncStatus> _jobs = new();
	private readonly Lock _gate = new();

	public PeerSyncStatus Status(Guid id) =>
		_jobs.GetValueOrDefault(id) ?? new PeerSyncStatus(false, 0, 0, Error: "The sync was interrupted. Start it again.");

	/// <summary>Starts a sync, or joins the one that is running.</summary>
	/// <param name="revert">Also undo what was changed on the server that only receives.</param>
	public PeerSyncStatus Start(Guid id, bool revert = false)
	{
		lock (_gate)
		{
			if (_jobs.TryGetValue(id, out var current) && current.Running)
			{
				return revert ? throw Busy() : current;
			}

			var started = _jobs[id] = new PeerSyncStatus(true, 0, 0);
			_ = Task.Run(() => RunAsync(id, revert));
			return started;
		}
	}

	public static VaultException Busy() => new(VaultError.Conflict, "A sync is running. Try again when it is done.");

	private async Task RunAsync(Guid id, bool revert)
	{
		try
		{
			await using var scope = scopes.CreateAsyncScope();
			var result = await scope.ServiceProvider.GetRequiredService<PeerSyncService>().SyncAsync(id, lifetime.ApplicationStopping,
				(received, sent) => _jobs[id] = new PeerSyncStatus(true, received, sent), revert);
			_jobs[id] = new PeerSyncStatus(false, result.Received, result.Sent, result);
		}
		catch (Exception e)
		{
			if (e is not VaultException)
			{
				logger.LogError(e, "Sync with linked server {Id} failed", id);
			}

			_jobs[id] = _jobs[id] with { Running = false, Error = e is VaultException ? e.Message : "The sync failed. The server's log says why." };
		}
	}
}
