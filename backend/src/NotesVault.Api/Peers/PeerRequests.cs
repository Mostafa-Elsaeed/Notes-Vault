using System.Collections.Concurrent;

namespace NotesVault.Api.Peers;

/// <summary>
/// The incoming end of a link cannot reach the other server. What it wants waits here until that server asks for news.
/// Only in memory: after a restart the other server asks again within seconds.
/// </summary>
public class PeerRequests(TimeProvider time)
{
	/// <summary>A server that has not asked for news for this long is off, or too old to ask.</summary>
	public static readonly TimeSpan Silence = TimeSpan.FromSeconds(90);

	/// <summary>During a sync it does not ask, and a slow server can be busy with one page of changes for a while.</summary>
	private static readonly TimeSpan SilenceWhileSyncing = TimeSpan.FromMinutes(10);

	private enum Stage { Waiting, Syncing, Done }

	private record Request(Stage Stage, DateTimeOffset Since, PeerSyncResult? Result = null, string? Error = null, bool Revert = false);

	private readonly ConcurrentDictionary<Guid, DateTimeOffset> _asked = new();
	private readonly ConcurrentDictionary<Guid, DateTimeOffset> _seen = new();
	private readonly ConcurrentDictionary<Guid, Request> _requests = new();
	private readonly Lock _gate = new();

	private DateTimeOffset Now => time.GetUtcNow();

	/// <summary>The other server called, for whatever reason.</summary>
	public void Seen(Guid linkId) => _seen[linkId] = Now;

	/// <summary>Whether the other server asks for news, so that it can be told something.</summary>
	public bool Listens(Guid linkId) => _asked.TryGetValue(linkId, out var at) && Now - at < Silence
		|| _requests.TryGetValue(linkId, out var r) && r.Stage == Stage.Syncing && !Lost(linkId, r);

	public PeerSyncStatus Ask(Guid linkId, bool revert = false)
	{
		lock (_gate)
		{
			if (!Status(linkId).Running)
			{
				_requests[linkId] = new Request(Stage.Waiting, Now, Revert: revert);
			}
			else if (revert && !_requests[linkId].Revert)
			{
				throw PeerSyncJobs.Busy();
			}

			return Status(linkId);
		}
	}

	/// <summary>Called when the other server asks for news: whether it should sync now, and undo what was changed.</summary>
	public (bool Sync, bool Revert) Take(Guid linkId, PeerNewsRequest news)
	{
		lock (_gate)
		{
			_asked[linkId] = Now;
			if (!_requests.TryGetValue(linkId, out var request))
			{
				return default;
			}

			switch (request.Stage)
			{
				case Stage.Waiting:
					_requests[linkId] = request with { Stage = Stage.Syncing, Since = Now };
					return (true, request.Revert);
				case Stage.Syncing:
					_requests[linkId] = new Request(Stage.Done, Now, news.Done,
						news.Done is null ? news.Error ?? "The other server was interrupted. Try again." : null);
					return default;
				default:
					return default;
			}
		}
	}

	public PeerSyncStatus Status(Guid linkId)
	{
		if (!_requests.TryGetValue(linkId, out var request))
		{
			return new PeerSyncStatus(false, 0, 0, Error: "The sync was interrupted. Start it again.");
		}

		if (request.Stage == Stage.Done)
		{
			return new PeerSyncStatus(false, request.Result?.Received ?? 0, request.Result?.Sent ?? 0, request.Result, request.Error);
		}

		return Lost(linkId, request)
			? new PeerSyncStatus(false, 0, 0, Error: "The other server does not answer. Is it on, and does it have the latest version of Quanta?")
			: new PeerSyncStatus(true, 0, 0);
	}

	private bool Lost(Guid linkId, Request request)
	{
		var last = _seen.TryGetValue(linkId, out var seen) && seen > request.Since ? seen : request.Since;
		return Now - last > (request.Stage == Stage.Syncing ? SilenceWhileSyncing : Silence);
	}
}
