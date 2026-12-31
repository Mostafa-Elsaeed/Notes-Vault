using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>
/// Server-to-server sync. A link has two ends: the server that issued a key (incoming) and the server that was given
/// the key (outgoing). The outgoing end does all the work: it pulls the other server's changes, then pushes its own,
/// so only it has to be able to reach the other one. It starts here; <see cref="PeerSyncRun"/> does the steps.
/// </summary>
public class PeerSyncService(NotesDbContext db, PeerIdentity identity, PeerLinkService links, PeerClients clients, PeerBases bases,
	PeerFeed feed, PeerApplier applier, TimeProvider time, ILogger<PeerSyncService> logger)
{
	private static readonly ConcurrentDictionary<Guid, SemaphoreSlim> Locks = new();

	/// <summary>Asks the other server for news, and does what it wants. True when that was a sync.</summary>
	public async Task<bool> AskNewsAsync(Guid id, CancellationToken ct)
	{
		var link = await links.FindAsync(id, ct);
		var interval = link.IntervalMinutes;
		if (await NewsAsync(link, new PeerNewsRequest(interval, Flow: link.Flow), ct) is not { } news)
		{
			return false;
		}

		var changed = false;
		if (news.IntervalMinutes is { } wanted && wanted != interval && wanted is >= 0 and <= 10080)
		{
			interval = wanted;
			link.IntervalMinutes = wanted;
			changed = true;
		}

		if (news.Flow is { } flow && flow != link.Flow)
		{
			await bases.SetFlowAsync(link, flow, ct);
			changed = true;
		}

		if (changed)
		{
			await db.SaveChangesAsync(ct);
			if (!news.SyncNow)
			{
				await NewsAsync(link, new PeerNewsRequest(interval, Flow: link.Flow), ct); // so that it knows at once
			}
		}

		if (!news.SyncNow)
		{
			return false;
		}

		PeerNewsRequest outcome;
		try
		{
			outcome = new PeerNewsRequest(interval, await SyncAsync(id, ct, revert: news.Revert), Flow: link.Flow);
		}
		catch (VaultException e)
		{
			outcome = new PeerNewsRequest(interval, Error: e.Message, Flow: link.Flow);
		}

		await NewsAsync(link, outcome, ct);
		return true;
	}

	/// <summary>Null when the other server is away, turned off or too old to have news. The next sync tells the admin about that.</summary>
	private async Task<PeerNews?> NewsAsync(PeerLink link, PeerNewsRequest body, CancellationToken ct)
	{
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
		timeout.CancelAfter(TimeSpan.FromSeconds(15));
		try
		{
			using var client = clients.Open(link);
			return await client.NewsAsync(body, timeout.Token);
		}
		catch (Exception e) when (e is PeerException or HttpRequestException or OperationCanceledException or JsonException
			or CryptographicException && !ct.IsCancellationRequested)
		{
			logger.LogDebug(e, "No news from server {Name}", link.Name);
			return null;
		}
	}

	/// <param name="revert">One-way sync: also undo what was changed on the server that only receives.</param>
	/// <param name="progress">Told how many changes were received and sent so far.</param>
	public async Task<PeerSyncResult> SyncAsync(Guid id, CancellationToken ct, Action<int, int>? progress = null, bool revert = false)
	{
		var gate = Locks.GetOrAdd(id, _ => new SemaphoreSlim(1, 1));
		if (!await gate.WaitAsync(TimeSpan.FromMinutes(5), ct))
		{
			throw new VaultException(VaultError.Conflict, "A sync with this server is already running.");
		}

		try
		{
			if (!await identity.EnabledAsync(ct))
			{
				throw new VaultException(VaultError.BadRequest, "Server sync is turned off. Turn it on to sync.");
			}

			var link = await links.FindAsync(id, ct);
			if (link.Direction != PeerDirection.Outgoing)
			{
				throw new VaultException(VaultError.BadRequest, "The other server runs the sync for this link.");
			}

			PeerSyncResult result;
			try
			{
				result = await RunAsync(link, progress, revert, ct);
			}
			catch (Exception e) when (e is PeerException or HttpRequestException or TaskCanceledException or JsonException
				&& !ct.IsCancellationRequested)
			{
				logger.LogWarning(e, "Sync with server {Name} failed", link.Name);
				await RecordAsync(id, false, e is PeerException ? e.Message : $"Could not reach the server: {e.Message}");
				throw new VaultException(VaultError.BadRequest, e is PeerException ? e.Message : $"Could not reach the server: {e.Message}");
			}

			await RecordAsync(id, true, result.Message);
			return result;
		}
		finally
		{
			gate.Release();
		}
	}

	private async Task<PeerSyncResult> RunAsync(PeerLink link, Action<int, int>? progress, bool revert, CancellationToken ct)
	{
		var remote = await clients.GreetAsync(link, ct);
		if (link.RemoteServerId is { } known && known != remote.ServerId)
		{
			throw new PeerException("A different server now answers at this address. Remove the link and connect again.");
		}

		if (remote.Flow is { } wanted && wanted != link.Flow)
		{
			await bases.SetFlowAsync(link, wanted, ct);
			await db.SaveChangesAsync(ct);
			remote = await clients.GreetAsync(link, ct); // so that it knows
		}

		if (remote.Flow is null && link.Flow != PeerFlow.Both)
		{
			throw new PeerException("The other server does not know one-way sync yet. Update it to the latest version of Quanta.");
		}

		if (revert && link.Flow == PeerFlow.Both)
		{
			throw new PeerException("The servers sync both ways now, so there is nothing to revert.");
		}

		using var client = clients.Open(link);
		return await new PeerSyncRun(db, feed, applier, bases, client, link, progress, revert, ct).RunAsync(remote.Mirrored);
	}

	private Task RecordAsync(Guid linkId, bool ok, string message)
	{
		var now = time.GetUtcNow().UtcDateTime;
		var text = message.Length > 2000 ? message[..2000] : message;
		return db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s
			.SetProperty(l => l.LastSyncAt, now)
			.SetProperty(l => l.LastSyncOk, ok)
			.SetProperty(l => l.LastMessage, text), CancellationToken.None);
	}
}
