using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>The incoming end of a link: it issued the key, and answers the server that has it (<see cref="PeerClient"/>).</summary>
public class PeerResponder(NotesDbContext db, PeerIdentity identity, PeerFeed feed, PeerApplier applier, PeerBases bases,
	PeerRequests requests, TimeProvider time)
{
	private DateTime Now => time.GetUtcNow().UtcDateTime;

	/// <summary>The incoming link a request's bearer key belongs to, or null.</summary>
	public async Task<PeerLink?> AuthenticateAsync(HttpRequest request, CancellationToken ct)
	{
		var header = request.Headers.Authorization.ToString();
		if (!header.StartsWith("Bearer ", StringComparison.Ordinal))
		{
			return null;
		}

		var hash = IssuedKey.Hash(header["Bearer ".Length..].Trim());
		var link = await db.PeerLinks.FirstOrDefaultAsync(l => l.Direction == PeerDirection.Incoming && l.KeyHash == hash, ct);
		if (link is not null)
		{
			requests.Seen(link.Id);
		}

		return link;
	}

	public async Task<PeerHello> GreetAsync(PeerLink link, PeerHello caller, CancellationToken ct)
	{
		var hello = await identity.HelloAsync(ct);
		if (caller.ServerId == hello.ServerId)
		{
			throw new VaultException(VaultError.BadRequest, "A server cannot be linked to itself.");
		}

		link.RemoteServerId = caller.ServerId;
		link.RemoteName = PeerIdentity.CleanName(caller.Name, "Linked server");
		link.LastSyncAt = Now;
		link.LastSyncOk = true;
		link.LastMessage = "Connected";
		await AgreeAsync(link, caller.Flow, ct);
		await db.SaveChangesAsync(ct);
		return hello with { Flow = Opposite(link.Flow), Mirrored = link.MirroredAt is not null };
	}

	/// <summary>Incoming: takes over the direction of the other server, unless another one was chosen here since.</summary>
	private async Task AgreeAsync(PeerLink link, PeerFlow? theirs, CancellationToken ct)
	{
		if (theirs is not { } flow)
		{
			return; // too old to know of directions
		}

		if (link.Flow == Opposite(flow))
		{
			link.FlowPending = false;
		}
		else if (!link.FlowPending)
		{
			await bases.SetFlowAsync(link, Opposite(flow), ct);
		}
	}

	/// <param name="all">Everything, also what came from the other server, and files without their content.</param>
	public async Task<PeerPage> ChangesAsync(PeerLink link, PeerTable table, long since, bool all, CancellationToken ct)
	{
		EnsureMaySend(link);
		var page = await feed.ReadAsync(table, since, all ? null : link.Id, ct);
		return all ? page with { Items = page.Items.Select(PeerFeed.WithoutContent).ToList() } : page;
	}

	public Task<PeerPage> EntryAsync(PeerLink link, Guid id, CancellationToken ct)
	{
		EnsureMaySend(link);
		return feed.ReadEntryAsync(id, ct);
	}

	public async Task<PeerApplyResponse> FinishAsync(PeerLink link, PeerFinishRequest request, CancellationToken ct)
	{
		if (link.Flow != PeerFlow.Receive)
		{
			throw OtherDirection();
		}

		await applier.FinishMirrorAsync(link.Id, request.Revert, ct);
		return new PeerApplyResponse([]);
	}

	private static void EnsureMaySend(PeerLink link)
	{
		if (link.Flow == PeerFlow.Receive)
		{
			throw OtherDirection();
		}
	}

	private static VaultException OtherDirection() => new(VaultError.Conflict,
		"The direction of this link was changed on the other server. Sync again in a moment. If this message stays, update both servers.");

	public async Task<PeerApplyResponse> ReceiveAsync(PeerLink link, PeerApplyRequest request, CancellationToken ct)
	{
		var linkId = link.Id;
		var mirror = link.Flow == PeerFlow.Receive;
		if (link.Flow == PeerFlow.Send || (request.Full && !mirror))
		{
			throw OtherDirection(); // this server does not take changes from that one
		}

		var results = new List<PeerItemResult>();
		foreach (var item in request.Items)
		{
			if (mirror)
			{
				results.Add(await applier.MirrorAsync(item, linkId, request.Full, request.Force, ct));
				continue;
			}

			var @base = item.BaseHash is { } hash && item.BasePath is { } path ? new EntryBase(hash, path) : null;
			results.Add(await applier.ApplyAsync(item, linkId, @base, conflictCopies: false, ct));
		}

		await db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s
			.SetProperty(l => l.LastSyncAt, Now)
			.SetProperty(l => l.LastSyncOk, true)
			.SetProperty(l => l.LastMessage, $"Received {results.Count(r => r.Status == "applied")} changes"), ct);
		return new PeerApplyResponse(results);
	}

	/// <summary>Answers the other server's question for news: another interval, or a sync that somebody asked for here.</summary>
	public async Task<PeerNews> TellNewsAsync(PeerLink link, PeerNewsRequest news, CancellationToken ct)
	{
		if (link.WantedInterval is null || link.WantedInterval == news.IntervalMinutes)
		{
			link.WantedInterval = null;
			link.IntervalMinutes = news.IntervalMinutes;
		}

		// What the other server received was sent from here.
		var done = news.Done is { } d
			? d with { Received = d.Sent, Sent = d.Received, Accounts = [], Message = d.Reverted ? d.Message : PeerSyncResult.Describe(d.Sent, d.Received, d.Conflicts, d.Warnings.Count) }
			: null;
		if (done is not null)
		{
			link.LastMessage = done.Message;
		}

		await AgreeAsync(link, news.Flow, ct);
		await db.SaveChangesAsync(ct);
		var (sync, revert) = requests.Take(link.Id, news with { Done = done });
		return new PeerNews(link.WantedInterval, sync, Opposite(link.Flow), revert);
	}

	private static PeerFlow Opposite(PeerFlow flow) => flow switch
	{
		PeerFlow.Receive => PeerFlow.Send,
		PeerFlow.Send => PeerFlow.Receive,
		_ => PeerFlow.Both,
	};
}
