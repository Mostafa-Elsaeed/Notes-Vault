using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>
/// Reads the rows of one table that changed after a stamp, in stamp order, in pages. A page never splits rows
/// that share a stamp (one SaveChanges stamps many rows alike), so "after the last stamp" never skips any.
/// </summary>
public class PeerFeed(NotesDbContext db)
{
	public const int PageRows = 200;
	public const long PageBytes = 8 * 1024 * 1024;

	private record Row(Guid Id, DateTime Stamp, long Size);

	public static string Hash(VaultEntry entry) => entry.Kind == EntryKind.Folder
		? "folder"
		: Convert.ToHexStringLower(SHA256.HashData(VaultService.FileBytes(entry)));

	public static DateTime FromTicks(long ticks) => new(Math.Clamp(ticks, 0, DateTime.MaxValue.Ticks), DateTimeKind.Utc);

	/// <summary>Changes after <paramref name="sinceTicks"/>, leaving out rows that came from <paramref name="exclude"/>.</summary>
	public async Task<PeerPage> ReadAsync(PeerTable table, long sinceTicks, Guid? exclude, CancellationToken ct)
	{
		var since = FromTicks(sinceTicks);
		switch (table)
		{
			case PeerTable.Users:
			{
				var users = db.Users.AsNoTracking().Where(u => u.DemoUntil == null && (u.SyncSource == null || u.SyncSource != exclude));
				var (ids, next, more) = await SelectAsync(
					(after, take) => users.Where(u => u.SyncStamp > after).OrderBy(u => u.SyncStamp).Take(take)
						.Select(u => new Row(u.Id, u.SyncStamp, 1024)).ToListAsync(ct),
					stamp => users.Where(u => u.SyncStamp == stamp).Select(u => new Row(u.Id, u.SyncStamp, 1024)).ToListAsync(ct),
					since);
				var rows = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).ToListAsync(ct);
				return new PeerPage(rows.OrderBy(u => u.SyncStamp).Select(u => new PeerItem
				{
					Type = "user", Id = u.Id, Stamp = u.SyncStamp, Email = u.Email, PasswordHash = u.PasswordHash,
					SecurityStamp = u.SecurityStamp, IsDisabled = u.IsDisabled, LockoutEnd = u.LockoutEnd, CreatedAt = u.CreatedAt,
				}).ToList(), next, more);
			}

			case PeerTable.Vaults:
			{
				var vaults = db.Vaults.AsNoTracking().Where(v => v.Owner!.DemoUntil == null && (v.SyncSource == null || v.SyncSource != exclude));
				var (ids, next, more) = await SelectAsync(
					(after, take) => vaults.Where(v => v.SyncStamp > after).OrderBy(v => v.SyncStamp).Take(take)
						.Select(v => new Row(v.Id, v.SyncStamp, 512)).ToListAsync(ct),
					stamp => vaults.Where(v => v.SyncStamp == stamp).Select(v => new Row(v.Id, v.SyncStamp, 512)).ToListAsync(ct),
					since);
				var rows = await db.Vaults.AsNoTracking().Where(v => ids.Contains(v.Id)).ToListAsync(ct);
				return new PeerPage(rows.OrderBy(v => v.SyncStamp).Select(v => new PeerItem
				{
					Type = "vault", Id = v.Id, Stamp = v.SyncStamp, OwnerId = v.OwnerId, Name = v.Name, Position = v.Position, CreatedAt = v.CreatedAt,
				}).ToList(), next, more);
			}

			case PeerTable.Entries:
			{
				var entries = db.Entries.AsNoTracking().Where(e => e.Vault!.Owner!.DemoUntil == null && (e.SyncSource == null || e.SyncSource != exclude));
				var (ids, next, more) = await SelectAsync(
					(after, take) => entries.Where(e => e.SyncStamp > after).OrderBy(e => e.SyncStamp).Take(take)
						.Select(e => new Row(e.Id, e.SyncStamp, e.Size + 512)).ToListAsync(ct),
					stamp => entries.Where(e => e.SyncStamp == stamp).Select(e => new Row(e.Id, e.SyncStamp, e.Size + 512)).ToListAsync(ct),
					since);
				var rows = await db.Entries.AsNoTracking().Where(e => ids.Contains(e.Id)).ToListAsync(ct);
				return new PeerPage(rows.OrderBy(e => e.SyncStamp)
					// A folder before what is in it: a renamed one then moves, instead of being made anew next to the old one.
					.ThenBy(e => e.Kind == EntryKind.Folder ? 0 : 1).ThenBy(e => e.Path.Length)
					.Select(ToItem).ToList(), next, more);
			}

			default:
			{
				// A deletion that was undone (the row was recreated with the same id, e.g. an edit won over the delete) is stale.
				var tombs = db.SyncTombstones.AsNoTracking()
					.Where(t => t.SyncSource == null || t.SyncSource != exclude)
					.Where(t => !(t.Kind == SyncKind.Entry && db.Entries.Any(e => e.Id == t.EntityId))
						&& !(t.Kind == SyncKind.Vault && db.Vaults.Any(v => v.Id == t.EntityId))
						&& !(t.Kind == SyncKind.User && db.Users.Any(u => u.Id == t.EntityId)));
				var (ids, next, more) = await SelectAsync(
					(after, take) => tombs.Where(t => t.SyncStamp > after).OrderBy(t => t.SyncStamp).Take(take)
						.Select(t => new Row(t.Id, t.SyncStamp, 128)).ToListAsync(ct),
					stamp => tombs.Where(t => t.SyncStamp == stamp).Select(t => new Row(t.Id, t.SyncStamp, 128)).ToListAsync(ct),
					since);
				var rows = await db.SyncTombstones.AsNoTracking().Where(t => ids.Contains(t.Id)).ToListAsync(ct);
				return new PeerPage(rows.OrderBy(t => t.SyncStamp)
					.ThenByDescending(t => t.Path?.Length ?? 0) // what is in a folder before the folder
					.Select(t => new PeerItem
				{
					Type = "delete", Id = t.EntityId, Stamp = t.SyncStamp, DeletedType = t.Kind.ToString().ToLowerInvariant(),
					VaultId = t.VaultId, Path = t.Path,
				}).ToList(), next, more);
			}
		}
	}

	public static PeerItem ToItem(VaultEntry e) => new()
	{
		Type = "entry",
		Id = e.Id,
		Stamp = e.SyncStamp,
		VaultId = e.VaultId,
		Path = e.Path,
		IsFolder = e.Kind == EntryKind.Folder,
		Text = e.Content,
		Bytes = e.BinaryContent,
		Hash = Hash(e),
		CreatedAt = e.CreatedAt,
		ModifiedAt = e.ModifiedAt,
	};

	/// <summary>The item without the file's content: enough to tell whether the other server has the same.</summary>
	public static PeerItem WithoutContent(PeerItem item) =>
		item.Type == "entry" && !item.IsFolder ? item with { Text = null, Bytes = null, Light = true } : item;

	public async Task<PeerPage> ReadEntryAsync(Guid id, CancellationToken ct) =>
		new((await db.Entries.AsNoTracking().Where(e => e.Id == id).ToListAsync(ct)).Select(ToItem).ToList(), 0, false);

	/// <summary>Picks the ids of the next page and the stamp to continue after.</summary>
	private static async Task<(List<Guid> Ids, long Next, bool More)> SelectAsync(
		Func<DateTime, int, Task<List<Row>>> fetch, Func<DateTime, Task<List<Row>>> fetchGroup, DateTime since)
	{
		var rows = await fetch(since, PageRows + 1);
		if (rows.Count == 0)
		{
			return ([], since.Ticks, false);
		}

		// Fill the page up to the row and byte limits...
		var take = 0;
		long bytes = 0;
		while (take < rows.Count && take < PageRows && (take == 0 || bytes + rows[take].Size <= PageBytes))
		{
			bytes += rows[take].Size;
			take++;
		}

		var more = take < rows.Count;
		if (more && rows[take].Stamp == rows[take - 1].Stamp)
		{
			// ...but never end the page in the middle of rows that share a stamp.
			var stamp = rows[take - 1].Stamp;
			var start = take - 1;
			while (start > 0 && rows[start - 1].Stamp == stamp)
			{
				start--;
			}

			if (start > 0)
			{
				take = start;
			}
			else
			{
				var group = await fetchGroup(stamp);
				return (group.Select(r => r.Id).ToList(), stamp.Ticks, true);
			}
		}

		return (rows.Take(take).Select(r => r.Id).ToList(), rows[take - 1].Stamp.Ticks, more);
	}
}
