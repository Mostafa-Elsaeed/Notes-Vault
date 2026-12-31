using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>What both ends of a link last agreed on, file by file. Without it, nobody can tell who changed something.</summary>
public class PeerBases(NotesDbContext db)
{
	public Task<EntryBase?> FindAsync(Guid linkId, Guid entryId, CancellationToken ct) =>
		db.PeerEntryBases.AsNoTracking()
			.Where(b => b.LinkId == linkId && b.EntryId == entryId)
			.Select(b => new EntryBase(b.Hash, b.Path))
			.FirstOrDefaultAsync(ct);

	public async Task SetAsync(Guid linkId, PeerItem item, string hash, string? path, CancellationToken ct)
	{
		if (item.Type == "delete")
		{
			await db.PeerEntryBases.Where(b => b.LinkId == linkId && b.EntryId == item.Id).ExecuteDeleteAsync(ct);
			return;
		}

		if (item.Type != "entry" || item.IsFolder || path is null)
		{
			return;
		}

		db.ChangeTracker.Clear();
		var row = await db.PeerEntryBases.FirstOrDefaultAsync(b => b.LinkId == linkId && b.EntryId == item.Id, ct);
		if (row is null)
		{
			db.PeerEntryBases.Add(new PeerEntryBase { LinkId = linkId, EntryId = item.Id, Hash = hash, Path = path });
		}
		else
		{
			row.Hash = hash;
			row.Path = path;
		}

		await db.SaveChangesAsync(ct);
		db.ChangeTracker.Clear();
	}

	/// <summary>Changes the direction. What is known about the other server is worked out again.</summary>
	public async Task SetFlowAsync(PeerLink link, PeerFlow flow, CancellationToken ct)
	{
		link.Flow = flow;
		link.MirroredAt = null;
		// The end that runs a two-way sync goes on using what it knows about files.
		var all = link.Direction == PeerDirection.Incoming;
		await db.PeerEntryBases.Where(b => b.LinkId == link.Id
			&& (all || b.Hash == PeerApplier.VaultBase || b.Hash == PeerApplier.FolderBase)).ExecuteDeleteAsync(ct);
	}
}
