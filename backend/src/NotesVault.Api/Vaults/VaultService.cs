using System.Text;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Vaults;

/// <summary>
/// All vault and file operations. Every method takes the caller's user id and only ever touches
/// vaults owned by that user: a vault of someone else is reported as "not found", never as "forbidden",
/// so ids of other users' vaults cannot be probed.
/// </summary>
public class VaultService(NotesDbContext db, TimeProvider time, ServerSettingsService settings, DeletedFiles deleted)
{
	/// <summary>A new revision of a text file is kept at most this often while it is being edited.</summary>
	public static readonly TimeSpan RevisionInterval = TimeSpan.FromMinutes(2);

	/// <summary>
	/// Older revisions are thinned to one per period. The first tiers hold under 300 revisions however much a note
	/// is edited, so a busy day never pushes out last month's versions.
	/// </summary>
	private static readonly (TimeSpan UpToAge, TimeSpan OnePer)[] RevisionTiers =
	[
		(TimeSpan.FromHours(1), TimeSpan.Zero), // all of them
		(TimeSpan.FromDays(1), TimeSpan.FromMinutes(15)),
		(TimeSpan.FromDays(7), TimeSpan.FromHours(1)),
		(TimeSpan.MaxValue, TimeSpan.FromDays(1)),
	];

	public const int MaxRevisionsPerFile = 400;

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	// ---------- vaults ----------

	public async Task<List<VaultDto>> ListVaultsAsync(Guid userId, CancellationToken ct = default) =>
		await db.Vaults.AsNoTracking()
			.Where(v => v.OwnerId == userId)
			.OrderBy(v => v.Position == null).ThenBy(v => v.Position).ThenBy(v => v.Name)
			.Select(v => new VaultDto(v.Id, v.Name, v.CreatedAt))
			.ToListAsync(ct);

	public async Task<VaultDto> CreateVaultAsync(Guid userId, string? name, CancellationToken ct = default)
	{
		var clean = CleanVaultName(name);
		if (await db.Vaults.AnyAsync(v => v.OwnerId == userId && v.Name == clean, ct))
		{
			throw new VaultException(VaultError.Conflict, $"You already have a vault named '{clean}'.");
		}

		var vault = new Vault { Id = Guid.NewGuid(), OwnerId = userId, Name = clean, CreatedAt = Now };
		db.Vaults.Add(vault);
		await SaveAsync(ct);
		return new VaultDto(vault.Id, vault.Name, vault.CreatedAt);
	}

	public async Task<VaultDto> RenameVaultAsync(Guid userId, Guid vaultId, string? name, CancellationToken ct = default)
	{
		var vault = await GetVaultAsync(userId, vaultId, ct);
		var clean = CleanVaultName(name);
		if (await db.Vaults.AnyAsync(v => v.OwnerId == userId && v.Name == clean && v.Id != vaultId, ct))
		{
			throw new VaultException(VaultError.Conflict, $"You already have a vault named '{clean}'.");
		}

		vault.Name = clean;
		await SaveAsync(ct);
		return new VaultDto(vault.Id, vault.Name, vault.CreatedAt);
	}

	/// <summary>Puts the user's vaults in an order. Those that are not named, such as one just made on another device, follow as they were.</summary>
	public async Task<List<VaultDto>> ArrangeVaultsAsync(Guid userId, List<Guid> ids, CancellationToken ct = default)
	{
		var vaults = await db.Vaults.Where(v => v.OwnerId == userId)
			.OrderBy(v => v.Position == null).ThenBy(v => v.Position).ThenBy(v => v.Name)
			.ToListAsync(ct);
		var wanted = ids.Distinct().Select(id => vaults.Find(v => v.Id == id)).OfType<Vault>().ToList();
		var place = 0;
		foreach (var vault in wanted.Concat(vaults.Except(wanted)))
		{
			vault.Position = place++;
		}

		await SaveAsync(ct);
		return await ListVaultsAsync(userId, ct);
	}

	public async Task DeleteVaultAsync(Guid userId, Guid vaultId, CancellationToken ct = default)
	{
		var vault = await GetVaultAsync(userId, vaultId, ct);
		db.Vaults.Remove(vault);
		await SaveAsync(ct);
	}

	/// <summary>Throws unless the vault exists and belongs to the user.</summary>
	public Task EnsureVaultAsync(Guid userId, Guid vaultId, CancellationToken ct = default) => GetVaultAsync(userId, vaultId, ct);

	// ---------- entries ----------

	public async Task<List<EntryStatDto>> ListEntriesAsync(Guid userId, Guid vaultId, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var rows = await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId)
			.OrderBy(e => e.PathKey)
			.Select(e => new { e.Path, e.Kind, e.Size, e.CreatedAt, e.ModifiedAt, e.Version, Binary = e.BinaryContent != null })
			.ToListAsync(ct);

		return rows.Select(e => new EntryStatDto(e.Path, KindName(e.Kind), e.Size, e.CreatedAt.ToUnixMs(), e.ModifiedAt.ToUnixMs(),
			e.Version, e.Binary)).ToList();
	}

	public async Task<FileContentDto> ReadTextAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct = default)
	{
		var entry = await GetFileAsync(userId, vaultId, rawPath, ct);
		if (entry.BinaryContent is not null)
		{
			throw new VaultException(VaultError.BadRequest, $"'{entry.Path}' is a binary file; read it from /raw.");
		}

		return ToContentDto(entry);
	}

	/// <summary>A file's size and its path as it is stored.</summary>
	public async Task<(long Size, string Path)> FindFileAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var key = VaultPath.Key(VaultPath.Normalize(rawPath));
		var file = await db.Entries.AsNoTracking().Where(e => e.VaultId == vaultId && e.PathKey == key && e.Kind == EntryKind.File)
			.Select(e => new { e.Size, e.Path }).FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.NotFound, $"'{rawPath}' does not exist.");
		return (file.Size, file.Path);
	}

	public async Task<(byte[] Bytes, string Path)> ReadBinaryAsync(Guid userId, Guid vaultId, string? rawPath,
		CancellationToken ct = default)
	{
		var entry = await GetFileAsync(userId, vaultId, rawPath, ct);
		return (entry.BinaryContent ?? Encoding.UTF8.GetBytes(entry.Content ?? ""), entry.Path);
	}

	public async Task<FileContentDto> WriteTextAsync(Guid userId, Guid vaultId, string? rawPath, string? content,
		int? expectedVersion, CancellationToken ct = default, bool keepRevision = false, long? modified = null)
	{
		content ??= "";
		var (entry, isNew) = await OpenForWritingAsync(userId, vaultId, rawPath, LockedFolder.IsEncrypted(content), expectedVersion, ct);
		if (!isNew)
		{
			if (entry.Content == content && entry.BinaryContent is null)
			{
				return ToContentDto(entry);
			}

			await MaybeKeepRevisionAsync(entry, content, ct, keepRevision);
			entry.Version++;
		}

		entry.Content = content;
		entry.BinaryContent = null;
		entry.Size = Encoding.UTF8.GetByteCount(content);
		entry.ModifiedAt = ModifiedAt(entry, modified);
		await SaveAsync(ct);
		return ToContentDto(entry);
	}

	public async Task<EntryStatDto> WriteBinaryAsync(Guid userId, Guid vaultId, string? rawPath, byte[] bytes,
		CancellationToken ct = default, int? expectedVersion = null, long? modified = null)
	{
		var (entry, isNew) = await OpenForWritingAsync(userId, vaultId, rawPath, LockedFolder.IsEncrypted(bytes), expectedVersion, ct);
		if (!isNew)
		{
			entry.Version++;
		}

		entry.Content = null;
		entry.BinaryContent = bytes;
		entry.Size = bytes.LongLength;
		entry.ModifiedAt = ModifiedAt(entry, modified);
		await SaveAsync(ct);
		return ToStatDto(entry);
	}

	/// <summary>The file at this path, after all checks. A new one is added, with its folders, and saved together with what is written.</summary>
	private async Task<(VaultEntry Entry, bool IsNew)> OpenForWritingAsync(Guid userId, Guid vaultId, string? rawPath, bool isEncrypted, int? expectedVersion, CancellationToken ct)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(rawPath);
		await EnsureMayWriteAsync(vaultId, path, isEncrypted, ct);

		var entry = await FindEntryAsync(vaultId, path, ct);
		EnsureVersion(entry, path, expectedVersion);
		if (entry is not null)
		{
			EnsureIsFile(entry);
			return (entry, false);
		}

		await EnsureFoldersAsync(vaultId, path, ct);
		entry = NewEntry(vaultId, path, EntryKind.File);
		db.Entries.Add(entry);
		return (entry, true);
	}

	/// <summary>Somebody else can have written since the app has read the file.</summary>
	private static void EnsureVersion(VaultEntry? entry, string path, int? expected)
	{
		if (entry is null)
		{
			if (expected is > 0)
			{
				throw new VaultException(VaultError.Conflict, $"'{path}' was deleted by another client.");
			}

			return;
		}

		EnsureIsFile(entry);
		if (expected is not null && expected != entry.Version)
		{
			throw new VaultException(VaultError.Conflict, $"'{entry.Path}' was changed by another client (version {entry.Version}, you had {expected}).");
		}
	}

	/// <summary>A file that is imported keeps its date. One that was there gets the time of the change, as always.</summary>
	private DateTime ModifiedAt(VaultEntry entry, long? modified)
	{
		if (modified is not { } ms || db.Entry(entry).State != EntityState.Added || ms < 0 || ms > new DateTimeOffset(Now).ToUnixTimeMilliseconds())
		{
			return Now;
		}

		return DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime;
	}

	public async Task<EntryStatDto> CreateFolderAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(rawPath);
		if (await FindEntryAsync(vaultId, path, ct) is { } existing)
		{
			throw new VaultException(VaultError.Conflict,
				existing.Kind == EntryKind.Folder ? "Folder already exists." : "A file with that name already exists.");
		}

		await EnsureFoldersAsync(vaultId, path, ct);
		var folder = NewEntry(vaultId, path, EntryKind.Folder);
		db.Entries.Add(folder);
		await SaveAsync(ct);
		if (db.Entry(folder).State == EntityState.Detached)
		{
			throw new VaultException(VaultError.Conflict, "Folder already exists.");
		}

		return ToStatDto(folder);
	}

	/// <summary>Renames or moves a file, or a folder with everything inside it.</summary>
	public async Task<EntryStatDto> RenameAsync(Guid userId, Guid vaultId, string? rawFrom, string? rawTo,
		CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var from = VaultPath.Normalize(rawFrom);
		var to = VaultPath.Normalize(rawTo);
		var fromKey = VaultPath.Key(from);
		var toKey = VaultPath.Key(to);

		var entry = await FindEntryAsync(vaultId, from, ct)
			?? throw new VaultException(VaultError.NotFound, $"'{from}' does not exist.");

		if (from == to)
		{
			return ToStatDto(entry);
		}

		// A case-only rename ("note.md" -> "Note.md") targets the same key and is allowed.
		if (toKey != fromKey)
		{
			if (entry.Kind == EntryKind.Folder && VaultPath.IsSameOrDescendant(toKey, fromKey))
			{
				throw new VaultException(VaultError.BadRequest, "A folder cannot be moved into itself.");
			}

			if (await db.Entries.AnyAsync(e => e.VaultId == vaultId && e.PathKey == toKey, ct))
			{
				throw new VaultException(VaultError.Conflict, $"'{to}' already exists.");
			}

			await EnsureSameLockAsync(vaultId, entry, toKey, ct);
			await EnsureFoldersAsync(vaultId, to, ct);
		}

		var now = Now;
		if (entry.Kind == EntryKind.Folder)
		{
			var prefix = fromKey + "/";
			var children = await db.Entries
				.Where(e => e.VaultId == vaultId && e.PathKey.StartsWith(prefix))
				.ToListAsync(ct);
			foreach (var child in children)
			{
				child.Path = to + child.Path[from.Length..];
				child.PathKey = VaultPath.Key(child.Path);
			}
		}

		entry.Path = to;
		entry.PathKey = toKey;
		entry.ModifiedAt = now;
		entry.Version++;
		await SaveAsync(ct);
		return ToStatDto(entry);
	}

	public async Task DeleteAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(rawPath);
		var entry = await FindEntryAsync(vaultId, path, ct)
			?? throw new VaultException(VaultError.NotFound, $"'{path}' does not exist.");

		if (entry.Kind == EntryKind.Folder)
		{
			var prefix = entry.PathKey + "/";
			var children = await db.Entries
				.Where(e => e.VaultId == vaultId && e.PathKey.StartsWith(prefix))
				.ToListAsync(ct);
			await deleted.KeepAsync([entry, .. children], ct);
			db.Entries.RemoveRange(children);
		}
		else if (LockedFolder.IsMarker(entry.PathKey)
			&& await HasEncryptedFilesAsync(vaultId, entry.PathKey[..^LockedFolder.Marker.Length], ct))
		{
			throw new VaultException(VaultError.Conflict,
				$"'{entry.Path}' holds the key of this folder. Without it, the encrypted files in the folder could never be opened again.");
		}
		else
		{
			await deleted.KeepAsync([entry], ct);
		}

		db.Entries.Remove(entry);
		await SaveAsync(ct);
	}

	/// <summary>A deleted file or folder was written again to undo that: gives it back its versions and public links, when they are still there.</summary>
	public async Task BringBackAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(rawPath);
		var entry = await FindEntryAsync(vaultId, path, ct) ?? throw new VaultException(VaultError.NotFound, $"'{path}' does not exist.");
		await deleted.BringBackAsync(entry, ct);
		await SaveAsync(ct);
	}

	// ---------- revisions ----------

	public async Task<List<RevisionDto>> ListRevisionsAsync(Guid userId, Guid vaultId, string? rawPath,
		CancellationToken ct = default)
	{
		var entry = await GetFileAsync(userId, vaultId, rawPath, ct);
		var rows = await db.Revisions.AsNoTracking()
			.Where(r => r.EntryId == entry.Id)
			.OrderByDescending(r => r.CreatedAt)
			.Select(r => new { r.Id, r.CreatedAt, r.Content.Length })
			.ToListAsync(ct);
		return rows.Select(r => new RevisionDto(r.Id, r.CreatedAt.ToUnixMs(), r.Length)).ToList();
	}

	public async Task<RevisionContentDto> GetRevisionAsync(Guid userId, Guid vaultId, Guid revisionId,
		CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var revision = await db.Revisions.AsNoTracking()
			.Where(r => r.Id == revisionId && r.Entry!.VaultId == vaultId)
			.FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.NotFound, "Revision not found.");
		return new RevisionContentDto(revision.Id, revision.CreatedAt.ToUnixMs(), revision.Content);
	}

	// ---------- search ----------

	public async Task<List<SearchHitDto>> SearchAsync(Guid userId, Guid vaultId, string? query, CancellationToken ct = default)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var q = query?.Trim();
		if (string.IsNullOrEmpty(q))
		{
			return [];
		}

		// ToLower().Contains() translates to LOWER(...) LIKE on both SQLite and PostgreSQL,
		// which keeps search case-insensitive and portable. Good enough until a full-text index is added.
		var needle = q.ToLowerInvariant();
		var files = db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File && !e.PathKey.StartsWith(".obsidian/"));
		foreach (var locked in await LockedPrefixesAsync(vaultId, ct))
		{
			files = files.Where(e => !e.PathKey.StartsWith(locked));
		}

		var searched = files.Where(e => !e.PathKey.EndsWith(HandwritingFiles.Ink)); // only numbers

		var hits = await searched
			.Where(e => (e.PathKey.Contains(needle)
					|| (e.Content != null && !e.PathKey.EndsWith(Whiteboard.Extension) && e.Content.ToLower().Contains(needle))))
			.OrderBy(e => e.PathKey)
			.Take(100)
			.Select(e => new { e.Path, e.Content })
			.ToListAsync(ct);

		var found = hits.ToDictionary(h => h.Path,
			h => new SearchHitDto(h.Path, Snippet(Whiteboard.Is(h.Path) ? Whiteboard.Text(h.Content) : h.Content, needle)));

		// A whiteboard is mostly numbers and names of fields: only what is written on it counts.
		var boards = searched
			.Where(e => e.PathKey.EndsWith(Whiteboard.Extension) && e.Content != null && e.Content.ToLower().Contains(needle))
			.OrderBy(e => e.PathKey)
			.Select(e => new { e.Path, e.Content })
			.AsAsyncEnumerable();
		await foreach (var board in boards.WithCancellation(ct))
		{
			if (found.Count >= 100)
			{
				break;
			}

			if (Snippet(Whiteboard.Text(board.Content), needle) is { } snippet)
			{
				found[board.Path] = new SearchHitDto(board.Path, snippet);
			}
		}

		foreach (var hit in await settings.IsOnAsync(Features.HandwritingSearch, ct) ? await SearchHandwritingAsync(files, needle, ct) : [])
		{
			if (found.TryGetValue(hit.Path, out var known) ? known.Snippet is null : found.Count < 100)
			{
				found[hit.Path] = hit;
			}
		}

		return found.Values.OrderBy(f => VaultPath.Key(f.Path), StringComparer.Ordinal).ToList();
	}

	/// <summary>The first place in each file. What is written on a PDF is in a file next to it, but the PDF is what to open.</summary>
	private async Task<List<SearchHitDto>> SearchHandwritingAsync(IQueryable<VaultEntry> files, string needle, CancellationToken ct)
	{
		var parts = await files
			.Join(db.HandwritingParts, e => e.Id, p => p.EntryId, (e, p) => new { e.Path, e.PathKey, e.VaultId, p.Page, p.Text })
			.Where(x => x.Text.ToLower().Contains(needle))
			.Where(x => !x.PathKey.EndsWith(HandwritingFiles.Ink)
				|| db.Entries.Any(pdf => pdf.VaultId == x.VaultId && pdf.PathKey + ".ink" == x.PathKey))
			.OrderBy(x => x.PathKey).ThenBy(x => x.Page)
			.Take(1000)
			.ToListAsync(ct);
		return parts.GroupBy(x => x.Path).Select(g => g.First())
			.Select(x => HandwritingFiles.IsInk(x.Path)
				? new SearchHitDto(x.Path[..^".ink".Length], Snippet(x.Text, needle), x.Page, Handwriting: true)
				: new SearchHitDto(x.Path, Snippet(x.Text, needle), Handwriting: true))
			.ToList();
	}

	// ---------- locked folders ----------

	/// <summary>The keys of the vault's locked folders, each with a slash at the end.</summary>
	public async Task<List<string>> LockedPrefixesAsync(Guid vaultId, CancellationToken ct = default) =>
		(await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File && e.PathKey.EndsWith(LockedFolder.MarkerSuffix))
			.Select(e => e.PathKey)
			.ToListAsync(ct))
		.Select(k => k[..^LockedFolder.Marker.Length]).ToList();

	/// <summary>Refuses what cannot work on encrypted files: AI apps and public sharing.</summary>
	public async Task EnsureNotLockedAsync(Guid vaultId, string path, CancellationToken ct = default)
	{
		if (await IsLockedAsync(vaultId, path, ct))
		{
			throw new VaultException(VaultError.BadRequest, $"'{path}' is in a locked folder, which is private and encrypted.");
		}
	}

	public async Task<bool> IsLockedAsync(Guid vaultId, string path, CancellationToken ct = default) =>
		await LockOfAsync(vaultId, VaultPath.Key(path), ct) is not null;

	/// <summary>The marker of the locked folder that a path is in, without its content; null when it is in none.</summary>
	private async Task<string?> LockOfAsync(Guid vaultId, string pathKey, CancellationToken ct)
	{
		var markers = VaultPath.Ancestors(pathKey).Select(a => a + LockedFolder.MarkerSuffix).ToList();
		return markers.Count == 0
			? null
			: await db.Entries.AsNoTracking()
				.Where(e => e.VaultId == vaultId && markers.Contains(e.PathKey))
				.OrderByDescending(e => e.PathKey.Length)
				.Select(e => e.PathKey)
				.FirstOrDefaultAsync(ct);
	}

	/// <summary>
	/// Only encrypted files may be written to a locked folder. An app that does not know of the lock yet (a tab that was
	/// open on another device) would otherwise save readable text there.
	/// </summary>
	private async Task EnsureMayWriteAsync(Guid vaultId, string path, bool encrypted, CancellationToken ct)
	{
		var key = VaultPath.Key(path);
		var marker = await LockOfAsync(vaultId, key, ct);
		if (LockedFolder.IsMarker(key))
		{
			var folder = key[..^LockedFolder.Marker.Length];
			if ((marker is not null && marker != key)
				|| (await LockedPrefixesAsync(vaultId, ct)).Any(l => l != folder && l.StartsWith(folder, StringComparison.Ordinal)))
			{
				throw new VaultException(VaultError.BadRequest, "A locked folder cannot be inside another one.");
			}

			await EndFolderSharesAsync(vaultId, folder, ct);
			return;
		}

		if (marker is null || encrypted)
		{
			return;
		}

		var content = await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.PathKey == marker).Select(e => e.Content).FirstOrDefaultAsync(ct);
		if (!LockedFolder.IsBeingRemoved(content))
		{
			throw new VaultException(VaultError.BadRequest,
				$"'{path}' is in a locked folder, so it was not saved without encryption. Reload the page and unlock the folder.");
		}
	}

	/// <summary>Moving a file across the border of a locked folder means encrypting or decrypting it, which only the browser can.</summary>
	private async Task EnsureSameLockAsync(Guid vaultId, VaultEntry entry, string toKey, CancellationToken ct)
	{
		var target = await LockOfAsync(vaultId, toKey, ct);
		if (LockedFolder.IsMarker(entry.PathKey) || LockedFolder.IsMarker(toKey) || await LockOfAsync(vaultId, entry.PathKey, ct) != target)
		{
			throw new VaultException(VaultError.BadRequest, "Items cannot be moved into or out of a locked folder this way. Reload the page and try again.");
		}

		if (target is not null && entry.Kind == EntryKind.Folder
			&& (await LockedPrefixesAsync(vaultId, ct)).Any(l => l.StartsWith(entry.PathKey + "/", StringComparison.Ordinal)))
		{
			throw new VaultException(VaultError.BadRequest, "A locked folder cannot be inside another one.");
		}
	}

	private async Task<bool> HasEncryptedFilesAsync(Guid vaultId, string prefix, CancellationToken ct)
	{
		var files = db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File && e.PathKey.StartsWith(prefix))
			.Select(e => new { e.Content, e.BinaryContent })
			.AsAsyncEnumerable();
		await foreach (var file in files.WithCancellation(ct))
		{
			if (LockedFolder.IsEncrypted(file.Content) || LockedFolder.IsEncrypted(file.BinaryContent))
			{
				return true;
			}
		}

		return false;
	}

	/// <summary>Removes what still shows a file's text from before it was encrypted: versions, public links, suggested changes, read handwriting.</summary>
	private async Task ForgetReadableCopiesAsync(VaultEntry entry, CancellationToken ct)
	{
		db.Revisions.RemoveRange(await db.Revisions.Where(r => r.EntryId == entry.Id).ToListAsync(ct));
		db.PublicShares.RemoveRange(await db.PublicShares.Where(s => s.EntryId == entry.Id).ToListAsync(ct));
		db.EditSuggestions.RemoveRange(await db.EditSuggestions.Where(s => s.EntryId == entry.Id).ToListAsync(ct));
		db.HandwritingFiles.RemoveRange(await db.HandwritingFiles.Where(h => h.EntryId == entry.Id).ToListAsync(ct));
	}

	/// <summary>A folder that gets locked is private from then on: its public link must not come back with the end of the lock. Not saved.</summary>
	/// <param name="prefix">The folder's key, with a slash at the end.</param>
	private async Task EndFolderSharesAsync(Guid vaultId, string prefix, CancellationToken ct)
	{
		await deleted.ForgetInAsync(vaultId, prefix, ct);
		var folder = prefix.TrimEnd('/');
		db.PublicShares.RemoveRange(await db.PublicShares
			.Where(s => s.Entry!.VaultId == vaultId && s.Entry.Kind == EntryKind.Folder && (s.Entry.PathKey == folder || s.Entry.PathKey.StartsWith(prefix)))
			.ToListAsync(ct));
	}

	// ---------- sync support (GitHub and server sync; the caller has already checked access) ----------

	/// <summary>Writes a file pulled from a sync source, keeping a revision of overwritten text. Not saved.</summary>
	/// <param name="seen">The file as the sync has compared it; null when there was none.</param>
	public async Task<VaultEntry> ApplySyncedFileAsync(Guid vaultId, string path, string? text, byte[]? bytes, VaultEntry? seen,
		CancellationToken ct = default)
	{
		var entry = await FindEntryAsync(vaultId, path, ct);
		EnsureAsSeen(entry, seen, path);
		if (entry is null)
		{
			await EnsureFoldersAsync(vaultId, path, ct);
			entry = NewEntry(vaultId, path, EntryKind.File);
			db.Entries.Add(entry);
			if (LockedFolder.IsMarker(entry.PathKey))
			{
				await EndFolderSharesAsync(vaultId, entry.PathKey[..^LockedFolder.Marker.Length], ct);
			}
		}
		else
		{
			EnsureIsFile(entry);
			if (entry.BinaryContent is null)
			{
				await MaybeKeepRevisionAsync(entry, bytes is null ? text ?? "" : null, ct);
			}

			entry.Version++;
		}

		entry.Content = bytes is null ? text ?? "" : null;
		entry.BinaryContent = bytes;
		entry.Size = bytes?.LongLength ?? Encoding.UTF8.GetByteCount(entry.Content!);
		entry.ModifiedAt = Now;
		return entry;
	}

	/// <summary>Deletes a file removed at a sync source. Not saved.</summary>
	public async Task RemoveSyncedFileAsync(Guid vaultId, VaultEntry seen, CancellationToken ct = default)
	{
		if (await FindEntryAsync(vaultId, seen.Path, ct) is { Kind: EntryKind.File } entry)
		{
			EnsureAsSeen(entry, seen, seen.Path);
			db.Entries.Remove(entry);
		}
	}

	/// <summary>Downloading takes a while, and what the user writes in that time must not be overwritten.</summary>
	private static void EnsureAsSeen(VaultEntry? now, VaultEntry? seen, string path)
	{
		if (now?.Kind != EntryKind.Folder && (now?.Id != seen?.Id || now?.Version != seen?.Version))
		{
			throw new ChangedDuringSyncException(path);
		}
	}

	public Task SaveSyncChangesAsync(CancellationToken ct = default) => SaveAsync(ct);

	/// <summary>The bytes a file holds: UTF-8 for text files.</summary>
	public static byte[] FileBytes(VaultEntry entry) => entry.BinaryContent ?? Encoding.UTF8.GetBytes(entry.Content ?? "");

	// ---------- helpers ----------

	internal async Task<Vault> GetVaultAsync(Guid userId, Guid vaultId, CancellationToken ct) =>
		await db.Vaults.FirstOrDefaultAsync(v => v.Id == vaultId && v.OwnerId == userId, ct)
		?? throw new VaultException(VaultError.NotFound, "Vault not found.");

	internal async Task<VaultEntry> GetFileAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct)
	{
		await GetVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(rawPath);
		var entry = await FindEntryAsync(vaultId, path, ct)
			?? throw new VaultException(VaultError.NotFound, $"'{path}' does not exist.");
		EnsureIsFile(entry);
		return entry;
	}

	internal Task<VaultEntry?> FindEntryAsync(Guid vaultId, string path, CancellationToken ct)
	{
		var key = VaultPath.Key(path);
		return db.Entries.FirstOrDefaultAsync(e => e.VaultId == vaultId && e.PathKey == key, ct);
	}

	/// <summary>Creates any missing parent folders of <paramref name="path"/>, like Obsidian does on create.</summary>
	internal async Task EnsureFoldersAsync(Guid vaultId, string path, CancellationToken ct)
	{
		var ancestors = VaultPath.Ancestors(path).ToList();
		if (ancestors.Count == 0)
		{
			return;
		}

		var keys = ancestors.Select(VaultPath.Key).ToList();
		var existing = await db.Entries
			.Where(e => e.VaultId == vaultId && keys.Contains(e.PathKey))
			.ToDictionaryAsync(e => e.PathKey, ct);

		foreach (var folder in ancestors)
		{
			if (existing.TryGetValue(VaultPath.Key(folder), out var found))
			{
				if (found.Kind != EntryKind.Folder)
				{
					throw new VaultException(VaultError.Conflict, $"'{found.Path}' is a file, not a folder.");
				}

				continue;
			}

			// Entities added earlier in this unit of work are not visible to the query above.
			var pending = db.ChangeTracker.Entries<VaultEntry>()
				.Any(e => e.Entity.VaultId == vaultId && e.Entity.PathKey == VaultPath.Key(folder));
			if (!pending)
			{
				db.Entries.Add(NewEntry(vaultId, folder, EntryKind.Folder));
			}
		}
	}

	/// <param name="next">The text that is about to replace the entry's text; null when it becomes a binary file.</param>
	/// <param name="always">Keep it even when another one was kept moments ago.</param>
	internal async Task MaybeKeepRevisionAsync(VaultEntry entry, string? next, CancellationToken ct, bool always = false)
	{
		var encrypted = LockedFolder.IsEncrypted(entry.Content);
		if (LockedFolder.IsEncrypted(next) != encrypted)
		{
			if (!encrypted)
			{
				await ForgetReadableCopiesAsync(entry, ct);
			}
			else
			{
				// The folder's key goes away with its lock, and nothing could open these any more.
				db.Revisions.RemoveRange(await db.Revisions.Where(r => r.EntryId == entry.Id).ToListAsync(ct));
			}

			return;
		}

		if (string.IsNullOrEmpty(entry.Content) || entry.PathKey.StartsWith(".obsidian/", StringComparison.Ordinal))
		{
			return;
		}

		var since = Now - RevisionInterval;
		if (!always && await db.Revisions.AnyAsync(r => r.EntryId == entry.Id && r.CreatedAt > since, ct))
		{
			return;
		}

		db.Revisions.Add(new EntryRevision
		{
			Id = Guid.NewGuid(),
			EntryId = entry.Id,
			Content = entry.Content,
			CreatedAt = Now,
		});

		var kept = await db.Revisions.AsNoTracking()
			.Where(r => r.EntryId == entry.Id)
			.OrderByDescending(r => r.CreatedAt)
			.Select(r => new { r.Id, r.CreatedAt })
			.ToListAsync(ct);
		var stale = StaleRevisions(kept.Select(r => (r.Id, r.CreatedAt)), Now);
		if (stale.Count > 0)
		{
			db.Revisions.RemoveRange(await db.Revisions.Where(r => stale.Contains(r.Id)).ToListAsync(ct));
		}
	}

	/// <summary>Thins out older revisions so a note's history reaches far back without growing forever.</summary>
	/// <param name="newestFirst">The revisions already stored, without the one being added.</param>
	public static List<Guid> StaleRevisions(IEnumerable<(Guid Id, DateTime CreatedAt)> newestFirst, DateTime now)
	{
		var stale = new List<Guid>();
		var periods = new HashSet<(TimeSpan, long)>();
		var count = 1;
		foreach (var (id, createdAt) in newestFirst)
		{
			var age = now - createdAt;
			var period = RevisionTiers.First(t => age <= t.UpToAge).OnePer;
			var isRepeat = period != TimeSpan.Zero && !periods.Add((period, createdAt.Ticks / period.Ticks));
			if (isRepeat || count >= MaxRevisionsPerFile)
			{
				stale.Add(id);
			}
			else
			{
				count++;
			}
		}

		return stale;
	}

	private VaultEntry NewEntry(Guid vaultId, string path, EntryKind kind)
	{
		var now = Now;
		return new VaultEntry
		{
			Id = Guid.NewGuid(),
			VaultId = vaultId,
			Path = path,
			PathKey = VaultPath.Key(path),
			Kind = kind,
			CreatedAt = now,
			ModifiedAt = now,
			Version = 1,
		};
	}

	private async Task SaveAsync(CancellationToken ct)
	{
		try
		{
			await db.SaveChangesAsync(ct);
		}
		catch (DbUpdateConcurrencyException)
		{
			throw new VaultException(VaultError.Conflict, "The item was changed by another client. Reload and try again.");
		}
		catch (DbUpdateException)
		{
			if (!await DropFoldersMadeMeanwhileAsync(ct))
			{
				// Most likely the unique (vault, path) index losing a race with another request.
				throw new VaultException(VaultError.Conflict, "An item with that path already exists.");
			}

			// Each time there are fewer new folders, so this ends.
			await SaveAsync(ct);
		}
	}

	/// <summary>
	/// Many files that come at once to a new folder all want to make it. Only the first can, and the others use that one.
	/// </summary>
	private async Task<bool> DropFoldersMadeMeanwhileAsync(CancellationToken ct)
	{
		var dropped = false;
		foreach (var added in db.ChangeTracker.Entries<VaultEntry>().Where(e => e.State == EntityState.Added && e.Entity.Kind == EntryKind.Folder).ToList())
		{
			var folder = added.Entity;
			if (await db.Entries.AsNoTracking().AnyAsync(e => e.VaultId == folder.VaultId && e.PathKey == folder.PathKey && e.Kind == EntryKind.Folder, ct))
			{
				added.State = EntityState.Detached;
				dropped = true;
			}
		}

		return dropped;
	}

	private static void EnsureIsFile(VaultEntry entry)
	{
		if (entry.Kind != EntryKind.File)
		{
			throw new VaultException(VaultError.BadRequest, $"'{entry.Path}' is a folder.");
		}
	}

	private static string CleanVaultName(string? name)
	{
		var clean = name?.Trim() ?? "";
		if (clean.Length is 0 or > 200 || clean.Any(char.IsControl))
		{
			throw new VaultException(VaultError.BadRequest, "Vault name must be 1-200 printable characters.");
		}

		return clean;
	}

	private static string? Snippet(string? content, string needle)
	{
		if (content is null)
		{
			return null;
		}

		var index = content.IndexOf(needle, StringComparison.OrdinalIgnoreCase);
		if (index < 0)
		{
			return null;
		}

		var start = Math.Max(0, index - 60);
		var end = Math.Min(content.Length, index + needle.Length + 60);
		return (start > 0 ? "…" : "") + content[start..end].ReplaceLineEndings(" ") + (end < content.Length ? "…" : "");
	}

	private static string KindName(EntryKind kind) => kind == EntryKind.Folder ? "folder" : "file";

	private static FileContentDto ToContentDto(VaultEntry e) =>
		new(e.Path, e.Content ?? "", e.Size, e.CreatedAt.ToUnixMs(), e.ModifiedAt.ToUnixMs(), e.Version);

	internal static EntryStatDto ToStatDto(VaultEntry e) =>
		new(e.Path, KindName(e.Kind), e.Size, e.CreatedAt.ToUnixMs(), e.ModifiedAt.ToUnixMs(), e.Version, e.BinaryContent is not null);
}
