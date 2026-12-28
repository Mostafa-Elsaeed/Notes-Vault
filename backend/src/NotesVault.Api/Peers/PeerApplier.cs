using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>The content hash and path both servers agreed on for a file after their last sync.</summary>
public record EntryBase(string Hash, string Path);

/// <summary>
/// Writes one change received from a linked server into this server's database. Used on both ends of a link:
/// the server that pulls (with conflict copies) and the server that is pushed to (which reports conflicts instead).
/// Every apply is idempotent: receiving the same change twice changes nothing the second time.
/// </summary>
public partial class PeerApplier(NotesDbContext db, VaultService vaults, TimeProvider time)
{
	public const string ConflictCopy = "conflict copy saved";

	/// <summary>An account here and one there became one, and it now has the other server's password.</summary>
	public const string PasswordTaken = "password of the other server";

	/// <summary>Status of a change this server already had.</summary>
	public const string Unchanged = "unchanged";

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	public Task<PeerItemResult> ApplyAsync(PeerItem item, Guid linkId, EntryBase? @base, bool conflictCopies,
		CancellationToken ct) =>
		RunAsync(item, linkId, () => item.Type switch
		{
			"user" => ApplyUserAsync(item, ct),
			"vault" => ApplyVaultAsync(item, ct),
			"entry" when item.IsFolder => ApplyFolderAsync(item, ct),
			"entry" => ApplyFileAsync(item, @base, conflictCopies, ct),
			"delete" => ApplyDeleteAsync(item, @base, ct),
			_ => Task.FromResult(Skipped(item, $"Unknown change type '{item.Type}'.")),
		}, ct);

	private async Task<PeerItemResult> RunAsync(PeerItem item, Guid linkId, Func<Task<PeerItemResult>> apply, CancellationToken ct)
	{
		try
		{
			return await RunOnceAsync(item, linkId, apply, ct);
		}
		catch (DbUpdateException)
		{
			// Somebody wrote the same note at this very moment. It will not happen twice.
			try
			{
				return await RunOnceAsync(item, linkId, apply, ct);
			}
			catch (DbUpdateException)
			{
				return Skipped(item, "The change clashed with data on this server.");
			}
		}
	}

	private async Task<PeerItemResult> RunOnceAsync(PeerItem item, Guid linkId, Func<Task<PeerItemResult>> apply, CancellationToken ct)
	{
		db.ChangeTracker.Clear();
		db.SendBack.Clear();
		db.ApplyingFromPeer = linkId;
		try
		{
			var result = await apply();
			if (result.Saved)
			{
				return result;
			}

			if (result.Status == "applied" && !db.ChangeTracker.HasChanges())
			{
				result = result with { Status = Unchanged };
			}
			else if (result.Status != "skipped")
			{
				await db.SaveChangesAsync(ct);
			}

			return result;
		}
		catch (VaultException e)
		{
			return Skipped(item, e.Message);
		}
		finally
		{
			db.ChangeTracker.Clear();
			db.SendBack.Clear();
			db.ApplyingFromPeer = null;
		}
	}

	public static string HashOf(PeerItem item) => item.IsFolder
		? "folder"
		: item is { Light: true, Hash: { } hash } ? hash
		: Convert.ToHexStringLower(SHA256.HashData(item.Bytes ?? Encoding.UTF8.GetBytes(item.Text ?? "")));

	/// <summary>This server's id for a user: a user merged into a local account by email maps to that account.</summary>
	public async Task<Guid> LocalUserIdAsync(Guid id, CancellationToken ct) =>
		await db.PeerUserAliases.Where(a => a.AliasId == id).Select(a => (Guid?)a.UserId).FirstOrDefaultAsync(ct) ?? id;

	// ---------- users and vaults: the change applied last wins ----------

	private async Task<PeerItemResult> ApplyUserAsync(PeerItem item, CancellationToken ct, bool force = false)
	{
		if (string.IsNullOrWhiteSpace(item.Email))
		{
			return Skipped(item, "User without an email.");
		}

		var normalized = item.Email.ToUpperInvariant();
		var localId = await LocalUserIdAsync(item.Id, ct);
		var user = await db.Users.FirstOrDefaultAsync(u => u.Id == localId, ct);
		if (user is null && !force && await DeletedHereAsync(SyncKind.User, localId, ct))
		{
			return Applied(item.Id); // the deletion travels the other way
		}

		var merged = false;
		if (user is null)
		{
			// The same person may have signed up on both servers: keep one account per email.
			user = await db.Users.FirstOrDefaultAsync(u => u.NormalizedEmail == normalized, ct);
			if (user is not null)
			{
				merged = true;
				db.PeerUserAliases.Add(new PeerUserAlias { AliasId = item.Id, UserId = user.Id });
				db.SendBack.Add(user.Id); // so the other server learns about this account and merges it the same way
				db.Entry(user).Property(u => u.SyncSource).IsModified = true;
			}
			else
			{
				user = new AppUser
				{
					Id = item.Id,
					UserName = item.Email,
					NormalizedUserName = normalized,
					Email = item.Email,
					NormalizedEmail = normalized,
					LockoutEnabled = true,
					SecurityStamp = item.SecurityStamp ?? Guid.NewGuid().ToString(),
					ConcurrencyStamp = Guid.NewGuid().ToString(),
					CreatedAt = item.CreatedAt ?? Now,
				};
				db.Users.Add(user);
			}
		}

		// A new stamp ends every session of the user here. That is right when the password was changed or the account was
		// disabled, but linking two servers is neither: it must not sign out the admin who is doing it.
		var newPassword = user.PasswordHash != item.PasswordHash;
		if (!merged && (newPassword || (item.IsDisabled && !user.IsDisabled)))
		{
			user.SecurityStamp = item.SecurityStamp ?? Guid.NewGuid().ToString();
		}

		user.PasswordHash = item.PasswordHash;
		user.DeleteAfter = null;
		user.IsDisabled = item.IsDisabled;
		if (item.IsDisabled)
		{
			user.LockoutEnd = DateTimeOffset.MaxValue;
		}
		else if (user.LockoutEnd == DateTimeOffset.MaxValue)
		{
			user.LockoutEnd = null;
		}

		db.ChangeTracker.DetectChanges();
		if (db.Entry(user).State == EntityState.Modified)
		{
			user.ConcurrencyStamp = Guid.NewGuid().ToString();
		}

		return Applied(item.Id) with { Message = merged && newPassword ? PasswordTaken : null };
	}

	/// <summary>
	/// Recent changes are read again in every sync. A vault that was renamed or moved here in the meantime, and not sent
	/// yet, must not go back to what the other server had before.
	/// </summary>
	public async Task<bool> IsOutdatedVaultAsync(PeerItem item, PeerCursors cursors, CancellationToken ct)
	{
		if (item.Type != "vault" || item.Stamp.Ticks > cursors.Pull.GetValueOrDefault(PeerTable.Vaults))
		{
			return false;
		}

		var sent = new DateTime(cursors.Push.GetValueOrDefault(PeerTable.Vaults), DateTimeKind.Utc);
		return await db.Vaults.AnyAsync(v => v.Id == item.Id && v.SyncSource == null && v.SyncStamp > sent, ct);
	}

	private async Task<PeerItemResult> ApplyVaultAsync(PeerItem item, CancellationToken ct)
	{
		var ownerId = await LocalUserIdAsync(item.OwnerId ?? Guid.Empty, ct);
		if (!await db.Users.AnyAsync(u => u.Id == ownerId, ct))
		{
			return Skipped(item, "The vault's owner is not on this server.");
		}

		var vault = await db.Vaults.FirstOrDefaultAsync(v => v.Id == item.Id, ct);
		if (vault is null && await DeletedHereAsync(SyncKind.Vault, item.Id, ct))
		{
			return Applied(item.Id); // the deletion travels the other way
		}

		if (vault is null)
		{
			vault = new Vault { Id = item.Id, OwnerId = ownerId, Name = "", CreatedAt = item.CreatedAt ?? Now };
			db.Vaults.Add(vault);
		}

		var name = string.IsNullOrWhiteSpace(item.Name) ? "Vault" : item.Name.Trim();
		var holder = await db.Vaults.FirstOrDefaultAsync(v => v.OwnerId == ownerId && v.Name == name && v.Id != item.Id, ct);
		if (holder is not null)
		{
			// Two vaults with the same name: the smaller id keeps it on every server, so the servers agree
			// instead of renaming each other's copy back and forth.
			if (item.Id.CompareTo(holder.Id) < 0)
			{
				holder.Name = await FreeVaultNameAsync(ownerId, name, item.Id, ct);
				Touch(holder);
				await db.SaveChangesAsync(ct);
			}
			else
			{
				name = await FreeVaultNameAsync(ownerId, name, item.Id, ct);
				db.SendBack.Add(vault.Id);
			}
		}

		vault.OwnerId = ownerId;
		vault.Name = name;
		vault.Position = item.Position ?? vault.Position;
		return Applied(item.Id);
	}

	private async Task<string> FreeVaultNameAsync(Guid ownerId, string name, Guid incomingId, CancellationToken ct)
	{
		for (var n = 2; ; n++)
		{
			var candidate = $"{name} ({n})";
			if (!await db.Vaults.AnyAsync(v => v.OwnerId == ownerId && v.Name == candidate && v.Id != incomingId, ct))
			{
				return candidate;
			}
		}
	}

	// ---------- folders: matched by path, the smaller id wins when two servers made the same folder ----------

	private async Task<PeerItemResult> ApplyFolderAsync(PeerItem item, CancellationToken ct)
	{
		if (await CheckEntryAsync(item, ct) is { } problem)
		{
			return problem;
		}

		var path = VaultPath.Normalize(item.Path);
		var vaultId = item.VaultId!.Value;
		var mine = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);
		var atPath = await FindAsync(vaultId, path, ct);

		if (mine is not null && SamePath(mine.Path, path))
		{
			return Applied(item.Id, "folder", mine.Path);
		}

		if (atPath is not null)
		{
			if (atPath.Kind != EntryKind.Folder)
			{
				return Skipped(item, $"'{path}' is a file here.");
			}

			if (mine is not null && !await HasChildrenAsync(mine, ct))
			{
				db.Entries.Remove(mine); // renamed onto a folder that already exists here
			}

			if (item.Id.CompareTo(atPath.Id) < 0 && mine is null)
			{
				// Same folder made on two servers: keep the smaller id everywhere.
				db.Entries.Remove(atPath);
				db.Entries.Add(NewEntry(item.Id, vaultId, path, EntryKind.Folder));
			}
			else if (atPath.Id != item.Id)
			{
				Touch(atPath);
			}

			return Applied(item.Id, "folder", path);
		}

		await vaults.EnsureFoldersAsync(vaultId, path, ct);
		if (mine is null)
		{
			db.Entries.Add(NewEntry(item.Id, vaultId, path, EntryKind.Folder));
		}
		else
		{
			SetPath(mine, path);
		}

		return Applied(item.Id, "folder", path);
	}

	// ---------- files: three-way merge against the last agreed state ----------

	private async Task<PeerItemResult> ApplyFileAsync(PeerItem item, EntryBase? @base, bool conflictCopies,
		CancellationToken ct)
	{
		if (await CheckEntryAsync(item, ct) is { } problem)
		{
			return problem;
		}

		var vaultId = item.VaultId!.Value;
		var remotePath = VaultPath.Normalize(item.Path);
		var remoteHash = HashOf(item);
		var local = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);

		if (local is null)
		{
			if (@base is not null && @base.Hash == remoteHash && SamePath(@base.Path, remotePath))
			{
				// Deleted here and unchanged there: the deletion travels the other way.
				return Applied(item.Id, remoteHash, remotePath);
			}

			var entry = NewEntry(item.Id, vaultId, remotePath, EntryKind.File);
			entry.CreatedAt = item.CreatedAt ?? Now;
			SetContent(entry, item);
			await PlaceAsync(entry, remotePath, ct);
			db.Entries.Add(entry);
			return Applied(item.Id, remoteHash, entry.Path);
		}

		if (local.VaultId != vaultId || local.Kind != EntryKind.File)
		{
			return Skipped(item, "The file belongs elsewhere on this server.");
		}

		var localHash = PeerFeed.Hash(local);
		if (localHash == remoteHash && SamePath(local.Path, remotePath))
		{
			return Applied(item.Id, localHash, local.Path);
		}

		var localChanged = @base is null ? localHash != remoteHash : localHash != @base.Hash;
		var remoteChanged = @base is null || remoteHash != @base.Hash;
		var localMoved = @base is not null && !SamePath(local.Path, @base.Path);
		var conflict = false;

		if (localChanged && remoteChanged && localHash != remoteHash)
		{
			if (!conflictCopies)
			{
				return new PeerItemResult(item.Id, "conflict", localHash, local.Path, "Changed on both servers.");
			}

			// Keep this server's version where it is and save the other one next to it.
			var copyPath = await ConflictPathAsync(vaultId, local.Path, ct);
			var copy = NewEntry(Guid.NewGuid(), vaultId, copyPath, EntryKind.File);
			SetContent(copy, item);
			db.Entries.Add(copy);
			db.SendBack.Add(copy.Id);
			conflict = true;
		}
		else if (remoteChanged && !localChanged && localHash != remoteHash)
		{
			if (local.BinaryContent is null)
			{
				await vaults.MaybeKeepRevisionAsync(local, item.Bytes is null ? item.Text ?? "" : null, ct);
			}

			SetContent(local, item);
			local.Version++;
			localHash = remoteHash;
		}

		if (!localMoved && !SamePath(local.Path, remotePath))
		{
			await PlaceAsync(local, remotePath, ct);
		}

		if (localHash != remoteHash || !SamePath(local.Path, remotePath))
		{
			Touch(local); // the result differs from what the other server has: send it back
		}

		return new PeerItemResult(item.Id, "applied", localHash, local.Path, conflict ? ConflictCopy : null);
	}

	// ---------- deletions: an edit made on the other side wins over a delete ----------

	private async Task<PeerItemResult> ApplyDeleteAsync(PeerItem item, EntryBase? @base, CancellationToken ct)
	{
		switch (item.DeletedType)
		{
			case "user":
			{
				var id = await LocalUserIdAsync(item.Id, ct);
				var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);
				if (user is null)
				{
					return Applied(item.Id);
				}

				if (await IsAdminAsync(id, ct))
				{
					return Skipped(item, "Admins of this server are not deleted by other servers.");
				}

				db.Users.Remove(user);
				return Applied(item.Id);
			}

			case "vault":
			{
				if (await db.Vaults.FirstOrDefaultAsync(v => v.Id == item.Id, ct) is { } vault)
				{
					db.Vaults.Remove(vault);
				}

				return Applied(item.Id);
			}

			default:
			{
				var entry = await db.Entries.FirstOrDefaultAsync(e => e.Id == item.Id, ct);
				if (entry is null && item.VaultId is { } vaultId && item.Path is { Length: > 0 } path)
				{
					// A folder this server knows under another id.
					entry = await FindAsync(vaultId, VaultPath.Normalize(path), ct) is { Kind: EntryKind.Folder } folder
						? folder
						: null;
				}

				if (entry is null)
				{
					return Applied(item.Id);
				}

				if (entry.Kind == EntryKind.Folder)
				{
					if (!await HasChildrenAsync(entry, ct))
					{
						db.Entries.Remove(entry);
					}

					return Applied(item.Id);
				}

				if (@base is null || PeerFeed.Hash(entry) != @base.Hash)
				{
					// Changed here since the other server last saw it: keep it, and send it back.
					Touch(entry);
					return new PeerItemResult(item.Id, "kept", PeerFeed.Hash(entry), entry.Path, "Changed on this server.");
				}

				db.Entries.Remove(entry);
				return Applied(item.Id);
			}
		}
	}

	// ---------- helpers ----------

	private Task<bool> DeletedHereAsync(SyncKind kind, Guid id, CancellationToken ct) =>
		db.SyncTombstones.AnyAsync(t => t.Kind == kind && t.EntityId == id, ct);

	private async Task<PeerItemResult?> CheckEntryAsync(PeerItem item, CancellationToken ct)
	{
		if (item.VaultId is not { } vaultId || !await db.Vaults.AnyAsync(v => v.Id == vaultId, ct))
		{
			return Skipped(item, "The vault is not on this server.");
		}

		try
		{
			VaultPath.Normalize(item.Path);
			return null;
		}
		catch (VaultException e)
		{
			return Skipped(item, e.Message);
		}
	}

	/// <summary>Puts <paramref name="entry"/> at <paramref name="path"/>, or next to it if another file is there.</summary>
	private async Task PlaceAsync(VaultEntry entry, string path, CancellationToken ct)
	{
		var other = await FindAsync(entry.VaultId, path, ct);
		if (other is not null && other.Id != entry.Id)
		{
			if (other.Kind == EntryKind.File && entry.Id.CompareTo(other.Id) < 0)
			{
				// Two different files want the same name: the smaller id keeps it on every server.
				SetPath(other, await FreePathAsync(entry.VaultId, path, ct));
				Touch(other);
				await db.SaveChangesAsync(ct);
			}
			else
			{
				path = await FreePathAsync(entry.VaultId, path, ct);
				Touch(entry);
			}
		}

		await vaults.EnsureFoldersAsync(entry.VaultId, path, ct);
		SetPath(entry, path);
	}

	private async Task<string> FreePathAsync(Guid vaultId, string path, CancellationToken ct)
	{
		var folder = VaultPath.Parent(path);
		var name = Path.GetFileNameWithoutExtension(path);
		var ext = Path.GetExtension(path);
		for (var n = 2; ; n++)
		{
			var file = $"{name} ({n}){ext}";
			var candidate = folder is null ? file : $"{folder}/{file}";
			if (await FindAsync(vaultId, candidate, ct) is null)
			{
				return candidate;
			}
		}
	}

	private async Task<string> ConflictPathAsync(Guid vaultId, string path, CancellationToken ct)
	{
		var folder = VaultPath.Parent(path);
		var name = Path.GetFileNameWithoutExtension(path);
		var ext = Path.GetExtension(path);
		var stamp = Now.ToString("yyyy-MM-dd HHmm");
		for (var n = 1; ; n++)
		{
			var file = $"{name} (conflict {stamp}{(n > 1 ? $" {n}" : "")}){ext}";
			var candidate = folder is null ? file : $"{folder}/{file}";
			if (await FindAsync(vaultId, candidate, ct) is null)
			{
				return candidate;
			}
		}
	}

	private async Task<VaultEntry?> FindAsync(Guid vaultId, string path, CancellationToken ct)
	{
		var key = VaultPath.Key(path);
		return db.ChangeTracker.Entries<VaultEntry>()
				.Where(e => e.State != EntityState.Deleted)
				.Select(e => e.Entity)
				.FirstOrDefault(e => e.VaultId == vaultId && e.PathKey == key)
			?? await db.Entries.FirstOrDefaultAsync(e => e.VaultId == vaultId && e.PathKey == key, ct);
	}

	private Task<bool> HasChildrenAsync(VaultEntry folder, CancellationToken ct)
	{
		var prefix = folder.PathKey + "/";
		return db.Entries.AnyAsync(e => e.VaultId == folder.VaultId && e.PathKey.StartsWith(prefix), ct);
	}

	private VaultEntry NewEntry(Guid id, Guid vaultId, string path, EntryKind kind) => new()
	{
		Id = id,
		VaultId = vaultId,
		Path = path,
		PathKey = VaultPath.Key(path),
		Kind = kind,
		CreatedAt = Now,
		ModifiedAt = Now,
		Version = 1,
	};

	private void SetContent(VaultEntry entry, PeerItem item)
	{
		entry.Content = item.Bytes is null ? item.Text ?? "" : null;
		entry.BinaryContent = item.Bytes;
		entry.Size = item.Bytes?.LongLength ?? Encoding.UTF8.GetByteCount(entry.Content!);
		entry.ModifiedAt = item.ModifiedAt ?? Now;
	}

	private static void SetPath(VaultEntry entry, string path)
	{
		entry.Path = path;
		entry.PathKey = VaultPath.Key(path);
	}

	/// <summary>Marks a row as a local change, so the other server gets this server's version of it.</summary>
	private void Touch(ISyncTracked row)
	{
		db.SendBack.Add(row.Id);
		if (db.Entry(row).State is EntityState.Unchanged or EntityState.Modified)
		{
			db.Entry(row).Property(nameof(ISyncTracked.SyncSource)).IsModified = true;
		}
	}

	private static bool SamePath(string a, string b) => VaultPath.Key(a) == VaultPath.Key(b);

	private static PeerItemResult Applied(Guid id, string? hash = null, string? path = null) => new(id, "applied", hash, path);

	private static PeerItemResult Skipped(PeerItem item, string message) => new(item.Id, "skipped", Message: message);
}
