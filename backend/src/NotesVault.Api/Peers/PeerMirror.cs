using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>What was changed on a server that only receives, and so differs from the server it receives from.</summary>
public record LocalChanges(int Added, int Changed, int Deleted, List<string> Paths);

/// <summary>
/// One-way sync, on the server that only receives. The other server is right: its version of a note gets the name. What
/// was changed here is not sent, and it stays until the other server changes the same note (then it is saved as a
/// conflict copy) or an admin reverts it. Nothing is lost at once: deleted files are kept for a while.
/// The bases of the link say what the other server has. Here they also cover vaults and folders.
/// </summary>
public partial class PeerApplier
{
	/// <summary>Nothing new from the other server, or something that was changed here on purpose.</summary>
	public const string Held = "held";

	/// <summary>The item came without its content, and that is needed.</summary>
	public const string Need = "need";

	public const string VaultBase = "vault";
	public const string FolderBase = "folder";

	/// <summary>How long files and accounts that were deleted on the other server are kept.</summary>
	public static readonly TimeSpan KeepFor = TimeSpan.FromDays(30);

	/// <param name="full">Part of a comparison of everything, not a change that was made just now.</param>
	/// <param name="force">Undo what was changed here.</param>
	public Task<PeerItemResult> MirrorAsync(PeerItem item, Guid linkId, bool full, bool force, CancellationToken ct) =>
		RunAsync(item, linkId, () => item.Type switch
		{
			"user" => MirrorUserAsync(item, full, force, ct),
			"vault" => MirrorVaultAsync(item, linkId, full, force, ct),
			"entry" when item.IsFolder => MirrorFolderAsync(item, linkId, full, force, ct),
			"entry" => MirrorFileAsync(item, linkId, full, force, ct),
			"delete" => MirrorDeleteAsync(item, linkId, ct),
			_ => Task.FromResult(Skipped(item, $"Unknown change type '{item.Type}'.")),
		}, ct);

	private async Task<PeerItemResult> MirrorUserAsync(PeerItem item, bool full, bool force, CancellationToken ct)
	{
		if (full && !force)
		{
			var id = await LocalUserIdAsync(item.Id, ct);
			if (await db.Users.AnyAsync(u => u.Id == id, ct))
			{
				return new PeerItemResult(item.Id, Held);
			}
		}

		return await ApplyUserAsync(item, ct, force);
	}

	private async Task<PeerItemResult> MirrorVaultAsync(PeerItem item, Guid linkId, bool full, bool force, CancellationToken ct)
	{
		var ownerId = await LocalUserIdAsync(item.OwnerId ?? Guid.Empty, ct);
		if (!await db.Users.AnyAsync(u => u.Id == ownerId, ct))
		{
			return Skipped(item, "The vault's owner is not on this server.");
		}

		var name = string.IsNullOrWhiteSpace(item.Name) ? "Vault" : item.Name.Trim();
		var known = await SetMirrorBaseAsync(linkId, item.Id, VaultBase, name, ct);
		var vault = await db.Vaults.FirstOrDefaultAsync(v => v.Id == item.Id, ct);
		if (!force)
		{
			var news = known is null || known.Path != name;
			// Another order is news as well, but no reason to take back a name that was changed here.
			if (vault is not null && !full && !news && item.Position is { } place && place != vault.Position)
			{
				vault.Position = place;
				return Applied(item.Id);
			}

			if (vault is null ? await DeletedHereAsync(SyncKind.Vault, item.Id, ct) : full || !news)
			{
				return new PeerItemResult(item.Id, Held);
			}
		}

		if (await db.Vaults.FirstOrDefaultAsync(v => v.OwnerId == ownerId && v.Name == name && v.Id != item.Id, ct) is { } holder)
		{
			holder.Name = await FreeVaultNameAsync(ownerId, name, item.Id, ct);
			Touch(holder);
			await db.SaveChangesAsync(ct);
		}

		if (vault is null)
		{
			vault = new Vault { Id = item.Id, OwnerId = ownerId, Name = name, Position = item.Position, CreatedAt = item.CreatedAt ?? Now };
			db.Vaults.Add(vault);
			return Applied(item.Id);
		}

		var position = item.Position ?? vault.Position;
		var same = vault.Name == name && vault.OwnerId == ownerId && vault.Position == position;
		vault.OwnerId = ownerId;
		vault.Name = name;
		vault.Position = position;
		return same ? new PeerItemResult(item.Id, Unchanged) : Applied(item.Id);
	}

	private async Task<PeerItemResult> MirrorFolderAsync(PeerItem item, Guid linkId, bool full, bool force, CancellationToken ct)
	{
		if (await MissingVaultAsync(item, linkId, FolderBase, ct) is { } missing)
		{
			return missing;
		}

		var path = VaultPath.Normalize(item.Path);
		var vaultId = item.VaultId!.Value;
		var known = await SetMirrorBaseAsync(linkId, item.Id, FolderBase, path, ct);
		if (!force && known?.Path == path)
		{
			return new PeerItemResult(item.Id, Held);
		}

		var mine = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);
		var atPath = await FindAsync(vaultId, path, ct);
		if (atPath is { Kind: EntryKind.Folder })
		{
			if (mine is not null && mine.Id != atPath.Id && !await HasChildrenAsync(mine, ct))
			{
				db.Entries.Remove(mine); // renamed there to a folder that is already here
				return Applied(item.Id, FolderBase, path);
			}

			return new PeerItemResult(item.Id, Unchanged, FolderBase, path);
		}

		if (full && !force && (mine is not null || await DeletedHereAsync(SyncKind.Entry, item.Id, ct)))
		{
			return new PeerItemResult(item.Id, Held);
		}

		await MakeRoomAsync(vaultId, path, item.Id, ct);
		await vaults.EnsureFoldersAsync(vaultId, path, ct);
		if (mine is null)
		{
			db.Entries.Add(NewEntry(item.Id, vaultId, path, EntryKind.Folder));
		}
		else
		{
			SetPath(mine, path);
		}

		return Applied(item.Id, FolderBase, path);
	}

	private async Task<PeerItemResult> MirrorFileAsync(PeerItem item, Guid linkId, bool full, bool force, CancellationToken ct)
	{
		var hash = HashOf(item);
		if (await MissingVaultAsync(item, linkId, hash, ct) is { } missing)
		{
			return missing;
		}

		var path = VaultPath.Normalize(item.Path);
		var vaultId = item.VaultId!.Value;
		var local = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);
		if (local is not null && (local.VaultId != vaultId || local.Kind != EntryKind.File))
		{
			return Skipped(item, "The file belongs elsewhere on this server.");
		}

		var localHash = local is null ? null : PeerFeed.Hash(local);
		if (local is not null && localHash == hash && local.Path == path)
		{
			await SetMirrorBaseAsync(linkId, item.Id, hash, path, ct);
			if (local.SyncSource != linkId)
			{
				// Known to be the same there: from now on, another source means that it was changed here.
				await db.Entries.Where(e => e.Id == item.Id && e.Version == local.Version)
					.ExecuteUpdateAsync(s => s.SetProperty(e => e.SyncSource, linkId), ct);
			}

			return new PeerItemResult(item.Id, Unchanged, hash, path);
		}

		// Before everything was compared once, only the sender may know what both had last.
		var known = await db.PeerEntryBases.AsNoTracking().Where(b => b.LinkId == linkId && b.EntryId == item.Id)
				.Select(b => new EntryBase(b.Hash, b.Path)).FirstOrDefaultAsync(ct)
			?? (item is { BaseHash: { } baseHash, BasePath: { } basePath } ? new EntryBase(baseHash, basePath) : null);
		if (!force)
		{
			var nothingNew = known is not null && known.Hash == hash && known.Path == path;
			if (nothingNew || (full && (local is not null || await DeletedHereAsync(SyncKind.Entry, item.Id, ct))))
			{
				await SetMirrorBaseAsync(linkId, item.Id, hash, path, ct);
				return new PeerItemResult(item.Id, Held);
			}
		}

		if (item.Light)
		{
			return new PeerItemResult(item.Id, Need);
		}

		string? message = null;
		var agreed = known?.Hash;
		if (local is null)
		{
			local = NewEntry(item.Id, vaultId, path, EntryKind.File);
			local.CreatedAt = item.CreatedAt ?? Now;
			SetContent(local, item);
			await MakeRoomAsync(vaultId, path, item.Id, ct);
			await vaults.EnsureFoldersAsync(vaultId, path, ct);
			db.Entries.Add(local);
		}
		else
		{
			if (localHash != hash)
			{
				if (localHash != agreed && !IsConfig(local.PathKey))
				{
					if (force)
					{
						await KeepAsync(local, local.Path, KeptReason.Reverted, ct);
					}
					else
					{
						var copy = NewEntry(Guid.NewGuid(), vaultId, await ConflictPathAsync(vaultId, local.Path, ct), EntryKind.File);
						copy.Content = local.Content;
						copy.BinaryContent = local.BinaryContent;
						copy.Size = local.Size;
						copy.ModifiedAt = local.ModifiedAt;
						await vaults.EnsureFoldersAsync(vaultId, copy.Path, ct);
						db.Entries.Add(copy);
						db.SendBack.Add(copy.Id);
						message = ConflictCopy;
					}
				}

				if (local.BinaryContent is null)
				{
					await vaults.MaybeKeepRevisionAsync(local, item.Bytes is null ? item.Text ?? "" : null, ct);
				}

				SetContent(local, item);
			}

			local.Version++;
			if (local.Path != path)
			{
				await MakeRoomAsync(vaultId, path, item.Id, ct);
				await vaults.EnsureFoldersAsync(vaultId, path, ct);
				SetPath(local, path);
			}
		}

		if (LockedFolder.IsMarker(path))
		{
			await ForgetReadableKeptAsync(vaultId, VaultPath.Key(path)[..^LockedFolder.Marker.Length], ct);
		}

		await SetMirrorBaseAsync(linkId, item.Id, hash, path, ct);
		return new PeerItemResult(item.Id, "applied", hash, path, message);
	}

	private async Task<PeerItemResult> MirrorDeleteAsync(PeerItem item, Guid linkId, CancellationToken ct)
	{
		if (item.DeletedType == "user")
		{
			var id = await LocalUserIdAsync(item.Id, ct);
			if (await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) is not { } user || user.DeleteAfter is not null)
			{
				return new PeerItemResult(item.Id, Unchanged);
			}

			if (await IsAdminAsync(id, ct))
			{
				return Skipped(item, "Admins of this server are not deleted by other servers.");
			}

			// Kept like deleted files are, with all its vaults. An admin can enable it again.
			user.IsDisabled = true;
			user.LockoutEnd = DateTimeOffset.MaxValue;
			user.SecurityStamp = Guid.NewGuid().ToString();
			user.ConcurrencyStamp = Guid.NewGuid().ToString();
			user.DeleteAfter = Now + KeepFor;
			return Applied(item.Id);
		}

		if (item.DeletedType == "vault")
		{
			if (await db.Vaults.AsNoTracking().FirstOrDefaultAsync(v => v.Id == item.Id, ct) is not { } gone)
			{
				await db.PeerEntryBases.Where(b => b.LinkId == linkId && b.EntryId == item.Id).ExecuteDeleteAsync(ct);
				return new PeerItemResult(item.Id, Unchanged);
			}

			await using var transaction = await db.Database.BeginTransactionAsync(ct);
			var files = await db.Entries.Where(e => e.VaultId == item.Id && e.Kind == EntryKind.File).Select(e => e.Id).ToListAsync(ct);
			foreach (var id in files)
			{
				// One at a time: a vault can hold more than fits in memory.
				var file = await db.Entries.AsNoTracking().FirstAsync(e => e.Id == id, ct);
				if (!IsConfig(file.PathKey))
				{
					db.KeptFiles.Add(ToKept(file, file.Path, gone.OwnerId, gone.Name, KeptReason.DeletedThere));
					await db.SaveChangesAsync(ct);
					db.ChangeTracker.Clear();
				}
			}

			await db.PeerEntryBases.Where(b => b.LinkId == linkId
				&& (b.EntryId == item.Id || db.Entries.Any(e => e.Id == b.EntryId && e.VaultId == item.Id))).ExecuteDeleteAsync(ct);
			db.Vaults.Remove(await db.Vaults.FirstAsync(v => v.Id == item.Id, ct));
			await db.SaveChangesAsync(ct);
			await transaction.CommitAsync(ct);
			return new PeerItemResult(item.Id, "applied") { Saved = true };
		}

		var known = await db.PeerEntryBases.FirstOrDefaultAsync(b => b.LinkId == linkId && b.EntryId == item.Id, ct);
		if (known is not null)
		{
			db.PeerEntryBases.Remove(known);
		}

		var entry = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);
		if (entry is null && item.VaultId is { } vaultId && item.Path is { Length: > 0 } path
			&& await FindAsync(vaultId, VaultPath.Normalize(path), ct) is { Kind: EntryKind.Folder } folder)
		{
			entry = folder; // this server knows it under another id
		}

		if (entry is null)
		{
			return new PeerItemResult(item.Id, Unchanged);
		}

		if (entry.Kind == EntryKind.Folder)
		{
			if (await HasChildrenAsync(entry, ct))
			{
				return new PeerItemResult(item.Id, Held); // it has files that are only here
			}

			db.Entries.Remove(entry);
			return Applied(item.Id);
		}

		if (PeerFeed.Hash(entry) != (known?.Hash ?? item.BaseHash))
		{
			return new PeerItemResult(item.Id, Held, Message: "Changed on this server."); // from now on, it is only here
		}

		await KeepAsync(entry, known?.Path ?? entry.Path, KeptReason.DeletedThere, ct);
		db.Entries.Remove(entry);
		return Applied(item.Id);
	}

	/// <summary>
	/// The end of a sync. Files that are only here go to the kept files when this is a revert; vaults that the other
	/// server does not have are left alone.
	/// </summary>
	public async Task FinishMirrorAsync(Guid linkId, bool revert, CancellationToken ct)
	{
		db.ChangeTracker.Clear();
		db.SendBack.Clear();
		db.ApplyingFromPeer = linkId;
		try
		{
			var bases = db.PeerEntryBases.Where(b => b.LinkId == linkId);
			var shared = await bases.Where(b => b.Hash == VaultBase).Select(b => b.EntryId).ToListAsync(ct);
			if (revert)
			{
				var extra = await db.Entries
					.Where(e => shared.Contains(e.VaultId) && (!bases.Any(b => b.EntryId == e.Id)
						|| (e.Kind == EntryKind.Folder && !bases.Any(b => b.EntryId == e.Id && b.Path == e.Path))))
					.Select(e => new { e.Id, e.Kind, e.Path }).ToListAsync(ct);
				foreach (var file in extra.Where(e => e.Kind == EntryKind.File))
				{
					var entry = await db.Entries.FirstAsync(e => e.Id == file.Id, ct);
					await KeepAsync(entry, entry.Path, KeptReason.Reverted, ct);
					db.Entries.Remove(entry);
					await db.SaveChangesAsync(ct);
					db.ChangeTracker.Clear();
				}

				// A folder can have another id there, so its path counts too.
				foreach (var folder in extra.Where(e => e.Kind == EntryKind.Folder).OrderByDescending(e => e.Path.Length))
				{
					var entry = await db.Entries.FirstAsync(e => e.Id == folder.Id, ct);
					if (!await HasChildrenAsync(entry, ct) && !await bases.AnyAsync(b => b.Hash == FolderBase && b.Path == folder.Path, ct))
					{
						db.Entries.Remove(entry);
						await db.SaveChangesAsync(ct);
					}
				}
			}

			// A folder that was renamed there took its own files along, but not the ones that are only here.
			var mine = await db.Entries.Where(e => shared.Contains(e.VaultId) && e.SyncSource != linkId)
				.Select(e => new { e.VaultId, e.Path }).ToListAsync(ct);
			foreach (var folder in mine.Where(e => VaultPath.Parent(e.Path) is not null).DistinctBy(e => (e.VaultId, VaultPath.Parent(e.Path))))
			{
				db.ChangeTracker.Clear();
				await vaults.EnsureFoldersAsync(folder.VaultId, folder.Path, ct);
				await db.SaveChangesAsync(ct);
			}

			await db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s.SetProperty(l => l.MirroredAt, Now), ct);
		}
		finally
		{
			db.ChangeTracker.Clear();
			db.ApplyingFromPeer = null;
		}
	}

	/// <param name="viewer">Whose files may be named. The numbers cover everybody's.</param>
	public async Task<LocalChanges> LocalChangesAsync(Guid linkId, Guid viewer, CancellationToken ct)
	{
		var bases = db.PeerEntryBases.AsNoTracking().Where(b => b.LinkId == linkId);
		int added = 0, changed = 0;
		var paths = new List<string>();
		var candidates = await db.Entries.AsNoTracking()
			.Where(e => e.Kind == EntryKind.File && (e.SyncSource == null || e.SyncSource != linkId)
				&& !e.PathKey.StartsWith(".obsidian/") && bases.Any(b => b.EntryId == e.VaultId && b.Hash == VaultBase))
			.Select(e => new { e.Id, e.Path, Mine = e.Vault!.OwnerId == viewer, Base = bases.FirstOrDefault(b => b.EntryId == e.Id) })
			.ToListAsync(ct);
		foreach (var file in candidates)
		{
			if (file.Base is null)
			{
				added++;
			}
			else if (file.Base.Path != file.Path
				|| PeerFeed.Hash(await db.Entries.AsNoTracking().FirstAsync(e => e.Id == file.Id, ct)) != file.Base.Hash)
			{
				changed++;
			}
			else
			{
				continue;
			}

			if (file.Mine)
			{
				paths.Add(file.Path);
			}
		}

		changed += await bases.CountAsync(b => b.Hash == VaultBase && db.Vaults.Any(v => v.Id == b.EntryId && v.Name != b.Path), ct);
		var deleted = await bases.Where(b => b.Hash != FolderBase && !b.Path.StartsWith(".obsidian/"))
			.CountAsync(b => !db.Entries.Any(e => e.Id == b.EntryId) && !db.Vaults.Any(v => v.Id == b.EntryId), ct);
		return new LocalChanges(added, changed, deleted, paths.Order().Take(20).ToList());
	}

	// ---------- helpers ----------

	/// <summary>The vault was deleted here, or could not be made: remember what the other server has, and leave it at that.</summary>
	private async Task<PeerItemResult?> MissingVaultAsync(PeerItem item, Guid linkId, string hash, CancellationToken ct)
	{
		if (await CheckEntryAsync(item, ct) is not { } problem)
		{
			return null;
		}

		if (item.VaultId is { } vaultId && !await db.Vaults.AnyAsync(v => v.Id == vaultId, ct)
			&& await DeletedHereAsync(SyncKind.Vault, vaultId, ct))
		{
			await SetMirrorBaseAsync(linkId, item.Id, hash, item.Path ?? "", ct);
			return new PeerItemResult(item.Id, Held);
		}

		return problem;
	}

	/// <summary>Moves files out of the way that are at <paramref name="path"/>, or where one of its folders has to be.</summary>
	private async Task MakeRoomAsync(Guid vaultId, string path, Guid id, CancellationToken ct)
	{
		var keys = VaultPath.Ancestors(path).Append(path).Select(VaultPath.Key).ToList();
		var others = await db.Entries.Where(e => e.VaultId == vaultId && e.Id != id && keys.Contains(e.PathKey)).ToListAsync(ct);
		foreach (var other in others.Where(e => e.Kind == EntryKind.File))
		{
			SetPath(other, await FreePathAsync(vaultId, other.Path, ct));
			Touch(other);
			other.Version++;
			await db.SaveChangesAsync(ct);
		}

		if (others.FirstOrDefault(e => e.Kind == EntryKind.Folder && e.PathKey == VaultPath.Key(path)) is { } folder)
		{
			if (await HasChildrenAsync(folder, ct))
			{
				throw new VaultException(VaultError.Conflict, $"'{path}' is a folder here.");
			}

			db.Entries.Remove(folder);
			await db.SaveChangesAsync(ct);
		}
	}

	/// <summary>Records what the other server has. Returns what it had before.</summary>
	private async Task<EntryBase?> SetMirrorBaseAsync(Guid linkId, Guid id, string hash, string path, CancellationToken ct)
	{
		var row = await db.PeerEntryBases.FirstOrDefaultAsync(b => b.LinkId == linkId && b.EntryId == id, ct);
		if (row is null)
		{
			db.PeerEntryBases.Add(new PeerEntryBase { LinkId = linkId, EntryId = id, Hash = hash, Path = path });
			return null;
		}

		var before = new EntryBase(row.Hash, row.Path);
		row.Hash = hash;
		row.Path = path;
		return before;
	}

	private async Task KeepAsync(VaultEntry entry, string path, KeptReason reason, CancellationToken ct)
	{
		if (IsConfig(entry.PathKey))
		{
			return;
		}

		var vault = await db.Vaults.AsNoTracking().FirstAsync(v => v.Id == entry.VaultId, ct);
		db.KeptFiles.Add(ToKept(entry, path, vault.OwnerId, vault.Name, reason));
	}

	private KeptFile ToKept(VaultEntry entry, string path, Guid ownerId, string vaultName, KeptReason reason) => new()
	{
		Id = Guid.NewGuid(), OwnerId = ownerId, VaultId = entry.VaultId, VaultName = vaultName, Path = path,
		Content = entry.Content, BinaryContent = entry.BinaryContent, Size = entry.Size, KeptAt = Now, Reason = reason,
	};

	/// <summary>A folder was locked: what is kept from it must not stay readable, just like its versions.</summary>
	private async Task ForgetReadableKeptAsync(Guid vaultId, string prefix, CancellationToken ct)
	{
		foreach (var file in await db.KeptFiles.Where(k => k.VaultId == vaultId).Select(k => new { k.Id, k.Path }).ToListAsync(ct))
		{
			if (!VaultPath.Key(file.Path).StartsWith(prefix, StringComparison.Ordinal) || LockedFolder.IsMarker(file.Path))
			{
				continue;
			}

			var kept = await db.KeptFiles.FirstAsync(k => k.Id == file.Id, ct);
			if (!LockedFolder.IsEncrypted(kept.Content) && !LockedFolder.IsEncrypted(kept.BinaryContent))
			{
				db.KeptFiles.Remove(kept);
			}
		}
	}

	/// <summary>Settings and plugin data change by merely using the app: not worth a copy or a warning.</summary>
	private static bool IsConfig(string pathKey) => pathKey.StartsWith(".obsidian/", StringComparison.OrdinalIgnoreCase);

	private async Task<bool> IsAdminAsync(Guid userId, CancellationToken ct)
	{
		var role = await db.Roles.Where(r => r.Name == Roles.Admin).Select(r => r.Id).FirstOrDefaultAsync(ct);
		return await db.UserRoles.AnyAsync(r => r.UserId == userId && r.RoleId == role, ct);
	}
}
