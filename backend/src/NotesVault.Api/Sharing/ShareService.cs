using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Sharing;

public record ShareRequest(string Path, string? Password = null, bool RemovePassword = false);

public record ShareDto(string Path, string Token, bool HasPassword, long CreatedAt, bool IsFolder = false);

public record UnlockRequest(string? Password);

/// <param name="Path">From the shared folder on: the names of the folders around it are nobody's business.</param>
public record PublicFileDto(Guid Id, string Path, long ModifiedAt);

/// <summary>What a visitor gets. A locked note says nothing about itself, not even its title.</summary>
/// <param name="Files">For a folder: everything in it.</param>
/// <param name="Links">For a note in a folder: the targets of its links that lead to something else in the folder.</param>
public record PublicNoteDto(bool Locked, string? Title = null, string? Content = null, long? ModifiedAt = null,
	Dictionary<string, string>? Images = null, List<PublicFileDto>? Files = null, Dictionary<string, Guid>? Links = null);

/// <summary>
/// Public links to notes and folders. Nothing but the note, or what is in the folder, and the images that are embedded
/// can be reached through one. Hidden files, locked folders and handwriting on PDFs stay out of shared folders.
/// </summary>
public class ShareService(NotesDbContext db, VaultService vaults, ServerSettingsService settings, IDataProtectionProvider protection, TimeProvider time)
{
	public const int MinPasswordLength = 8;
	public static readonly TimeSpan UnlockLifetime = TimeSpan.FromHours(12);

	private static readonly PasswordHasher<PublicShare> Hasher = new();

	private readonly ITimeLimitedDataProtector _tickets =
		protection.CreateProtector("NotesVault.PublicShare.Unlock").ToTimeLimitedDataProtector();

	// ---------- the owner's side ----------

	public async Task<List<ShareDto>> ListAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		await RequireVaultAsync(userId, vaultId, ct);
		var rows = await db.PublicShares.AsNoTracking()
			.Where(s => s.Entry!.VaultId == vaultId)
			.OrderBy(s => s.Entry!.PathKey)
			.Select(s => new { s.Entry!.Path, s.Token, HasPassword = s.PasswordHash != null, s.CreatedAt, s.Entry!.Kind })
			.ToListAsync(ct);
		return rows.Select(s => new ShareDto(s.Path, s.Token, s.HasPassword, Ms(s.CreatedAt), s.Kind == EntryKind.Folder)).ToList();
	}

	/// <summary>Shares a note or a folder, or changes the password of its existing link (the link itself stays the same).</summary>
	public async Task<ShareDto> SaveAsync(Guid userId, Guid vaultId, ShareRequest request, CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).SharingEnabled)
		{
			throw new VaultException(VaultError.BadRequest, "Public sharing is turned off on this server.");
		}

		if (request.Password is { Length: < MinPasswordLength })
		{
			throw new VaultException(VaultError.BadRequest, $"The password must have at least {MinPasswordLength} characters.");
		}

		await RequireVaultAsync(userId, vaultId, ct);
		var path = VaultPath.Normalize(request.Path);
		var key = VaultPath.Key(path);
		var entry = await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.PathKey == key)
			.Select(e => new { e.Id, e.Path, e.Kind, IsText = e.BinaryContent == null })
			.FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.NotFound, $"'{path}' does not exist.");
		if (IsHidden(key) || (entry.Kind == EntryKind.File && (!entry.IsText || !IsNote(key))))
		{
			throw new VaultException(VaultError.BadRequest, "Only notes and folders can be shared.");
		}

		await vaults.EnsureNotLockedAsync(vaultId, path, ct);
		if (entry.Kind == EntryKind.Folder && (await vaults.LockedPrefixesAsync(vaultId, ct)).Contains(key + "/"))
		{
			throw new VaultException(VaultError.BadRequest, $"'{path}' is a locked folder, which is private and encrypted.");
		}

		var share = await db.PublicShares.FirstOrDefaultAsync(s => s.EntryId == entry.Id, ct);
		if (share is null)
		{
			share = new PublicShare
			{
				Id = Guid.NewGuid(),
				EntryId = entry.Id,
				Token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16)),
				CreatedAt = time.GetUtcNow().UtcDateTime,
			};
			db.PublicShares.Add(share);
		}

		if (request.Password is not null)
		{
			share.PasswordHash = Hasher.HashPassword(share, request.Password);
		}
		else if (request.RemovePassword)
		{
			share.PasswordHash = null;
		}

		try
		{
			await db.SaveChangesAsync(ct);
		}
		catch (DbUpdateException)
		{
			throw new VaultException(VaultError.Conflict, "This was just shared or deleted elsewhere. Try again.");
		}

		return new ShareDto(entry.Path, share.Token, share.PasswordHash is not null, Ms(share.CreatedAt), entry.Kind == EntryKind.Folder);
	}

	public async Task RemoveAsync(Guid userId, Guid vaultId, string? rawPath, CancellationToken ct)
	{
		await RequireVaultAsync(userId, vaultId, ct);
		var key = VaultPath.Key(VaultPath.Normalize(rawPath));
		await db.PublicShares.Where(s => s.Entry!.VaultId == vaultId && s.Entry.PathKey == key).ExecuteDeleteAsync(ct);
	}

	// ---------- the visitor's side ----------

	public async Task<PublicNoteDto> ReadAsync(string token, string? ticket, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket))
		{
			return new PublicNoteDto(Locked: true);
		}

		var entry = share.Entry!;
		if (entry.Kind == EntryKind.Folder)
		{
			var files = (await FilesInAsync(share, ct))
				.Select(f => new PublicFileDto(f.Id, f.Path[(entry.Path.Length + 1)..], Ms(f.ModifiedAt))).ToList();
			return new PublicNoteDto(false, entry.Path.Split('/')[^1], Files: files);
		}

		return await PublicNoteAsync(entry, $"/api/public/shares/{share.Token}/images", ct);
	}

	/// <summary>A note in a shared folder.</summary>
	public async Task<PublicNoteDto> ReadInFolderAsync(string token, string? ticket, Guid noteId, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket))
		{
			return new PublicNoteDto(Locked: true);
		}

		var files = await FilesInAsync(share, ct);
		var note = await EntryInAsync(files, noteId, wantNote: true, ct);
		var result = await PublicNoteAsync(note, $"/api/public/shares/{share.Token}/notes/{noteId}/images", ct);
		return result with { Links = await LinksAsync(note, result.Content!, files, ct) };
	}

	/// <summary>An image, only while a note in the shared folder embeds it. It may be anywhere in the vault, as for a shared note.</summary>
	public async Task<(byte[] Bytes, string Path)> ReadImageInFolderAsync(string token, string? ticket, Guid noteId, Guid imageId,
		CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket))
		{
			throw NotShared();
		}

		return await ImageOfAsync(await EntryInAsync(await FilesInAsync(share, ct), noteId, wantNote: true, ct), imageId, ct);
	}

	/// <summary>A file in a shared folder that is not a note. Notes have parts that visitors must not get.</summary>
	public async Task<(byte[] Bytes, string Path)> ReadFileInFolderAsync(string token, string? ticket, Guid fileId, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket))
		{
			throw NotShared();
		}

		var file = await EntryInAsync(await FilesInAsync(share, ct), fileId, wantNote: false, ct);
		return (VaultService.FileBytes(file), file.Path);
	}

	/// <summary>An image, only while the shared note embeds it.</summary>
	public async Task<(byte[] Bytes, string Path)> ReadImageAsync(string token, string? ticket, Guid imageId, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket) || share.Entry!.Kind != EntryKind.File)
		{
			throw NotShared();
		}

		return await ImageOfAsync(share.Entry, imageId, ct);
	}

	private async Task<(byte[] Bytes, string Path)> ImageOfAsync(VaultEntry note, Guid imageId, CancellationToken ct)
	{
		if (!(await EmbeddedImagesAsync(note, ShareContent.PublicText(note.Content ?? ""), ct)).ContainsValue(imageId))
		{
			throw NotShared();
		}

		var image = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.Id == imageId, ct) ?? throw NotShared();
		if (LockedFolder.IsEncrypted(image.BinaryContent))
		{
			throw NotShared();
		}

		return (VaultService.FileBytes(image), image.Path);
	}

	/// <summary>Checks the password and returns a ticket that opens the note for a while; null when it is wrong.</summary>
	public async Task<string?> UnlockAsync(string token, string? password, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (share.PasswordHash is not null
			&& Hasher.VerifyHashedPassword(share, share.PasswordHash, password ?? "") == PasswordVerificationResult.Failed)
		{
			return null;
		}

		return _tickets.Protect(TicketFor(share), UnlockLifetime);
	}

	private bool IsUnlocked(PublicShare share, string? ticket)
	{
		if (share.PasswordHash is null)
		{
			return true;
		}

		if (string.IsNullOrEmpty(ticket))
		{
			return false;
		}

		try
		{
			return _tickets.Unprotect(ticket) == TicketFor(share);
		}
		catch (CryptographicException)
		{
			return false; // expired, or not made by this server
		}
	}

	/// <summary>Bound to the password, so changing it locks out everyone who used the old one.</summary>
	private static string TicketFor(PublicShare share) =>
		$"{share.Id:N}:{Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(share.PasswordHash ?? "")))}";

	private async Task<PublicShare> FindAsync(string token, CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).SharingEnabled)
		{
			throw NotShared();
		}

		return await db.PublicShares.AsNoTracking()
			.Include(s => s.Entry)
			.FirstOrDefaultAsync(s => s.Token == token && !s.Entry!.Vault!.Owner!.IsDisabled, ct)
			?? throw NotShared();
	}

	private async Task<PublicNoteDto> PublicNoteAsync(VaultEntry note, string imagesUrl, CancellationToken ct)
	{
		var text = ShareContent.PublicText(note.Content ?? "");
		var images = (await EmbeddedImagesAsync(note, text, ct)).ToDictionary(i => i.Key, i => $"{imagesUrl}/{i.Value}");
		return new PublicNoteDto(false, Path.GetFileNameWithoutExtension(note.Path), text, Ms(note.ModifiedAt), images);
	}

	private record FileInFolder(Guid Id, string Path, string PathKey, DateTime ModifiedAt);

	/// <summary>What visitors of a shared folder may know of.</summary>
	private async Task<List<FileInFolder>> FilesInAsync(PublicShare share, CancellationToken ct)
	{
		var folder = share.Entry!;
		var prefix = folder.PathKey + "/";
		var locked = await vaults.LockedPrefixesAsync(folder.VaultId, ct);
		if (folder.Kind != EntryKind.Folder || locked.Any(l => prefix.StartsWith(l, StringComparison.Ordinal)))
		{
			throw NotShared();
		}

		return (await db.Entries.AsNoTracking()
				.Where(e => e.VaultId == folder.VaultId && e.Kind == EntryKind.File && e.PathKey.StartsWith(prefix))
				.OrderBy(e => e.PathKey)
				.Select(e => new FileInFolder(e.Id, e.Path, e.PathKey, e.ModifiedAt))
				.ToListAsync(ct))
			.Where(f => !IsHidden(f.PathKey) && !HandwritingFiles.IsInk(f.Path) && !locked.Any(l => f.PathKey.StartsWith(l, StringComparison.Ordinal)))
			.ToList();
	}

	private async Task<VaultEntry> EntryInAsync(List<FileInFolder> files, Guid id, bool wantNote, CancellationToken ct)
	{
		if (files.Find(f => f.Id == id) is not { } file || IsNote(file.PathKey) != wantNote)
		{
			throw NotShared();
		}

		var entry = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.Id == id, ct) ?? throw NotShared();
		// It may have been moved into a locked folder, and encrypted, since the list was made.
		if (LockedFolder.IsEncrypted(entry.Content) || LockedFolder.IsEncrypted(entry.BinaryContent))
		{
			throw NotShared();
		}

		return entry;
	}

	/// <summary>Links are looked up in the whole vault, or a link to a private note could lead to one here with the same name.</summary>
	private async Task<Dictionary<string, Guid>> LinksAsync(VaultEntry note, string publicText, List<FileInFolder> files, CancellationToken ct)
	{
		var targets = ShareContent.LinkTargets(publicText);
		if (targets.Count == 0)
		{
			return [];
		}

		var all = (await db.Entries.AsNoTracking()
				.Where(e => e.VaultId == note.VaultId && e.Kind == EntryKind.File)
				.OrderBy(e => e.PathKey)
				.Select(e => new { e.Id, e.PathKey })
				.ToListAsync(ct))
			.Where(f => !IsHidden(f.PathKey))
			.ToList();
		var shared = files.Select(f => f.Id).ToHashSet();
		var links = new Dictionary<string, Guid>();
		foreach (var target in targets)
		{
			var file = (Path.HasExtension(target) ? ShareContent.Resolve(target, note.Path, all, f => f.PathKey) : null)
				?? ShareContent.Resolve(target + ".md", note.Path, all, f => f.PathKey);
			if (file is not null && shared.Contains(file.Id))
			{
				links[target] = file.Id;
			}
		}

		return links;
	}

	private static bool IsNote(string pathKey) => pathKey.EndsWith(".md", StringComparison.Ordinal);

	private static bool IsHidden(string path) => path.Split('/').Any(s => s.StartsWith('.'));

	private async Task<Dictionary<string, Guid>> EmbeddedImagesAsync(VaultEntry note, string publicText, CancellationToken ct)
	{
		var targets = ShareContent.ImageTargets(publicText);
		if (targets.Count == 0)
		{
			return [];
		}

		var files = (await db.Entries.AsNoTracking()
				.Where(e => e.VaultId == note.VaultId && e.Kind == EntryKind.File)
				.OrderBy(e => e.PathKey)
				.Select(e => new { e.Id, e.Path })
				.ToListAsync(ct))
			.Where(f => ShareContent.IsImage(f.Path) && !IsHidden(f.Path))
			.ToList();

		var images = new Dictionary<string, Guid>();
		foreach (var target in targets)
		{
			if (ShareContent.Resolve(target, note.Path, files, f => f.Path) is { } file)
			{
				images[target] = file.Id;
			}
		}

		return images;
	}

	private async Task RequireVaultAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		if (!await db.Vaults.AnyAsync(v => v.Id == vaultId && v.OwnerId == userId, ct))
		{
			throw new VaultException(VaultError.NotFound, "Vault not found.");
		}
	}

	private static VaultException NotShared() => new(VaultError.NotFound, "This is not shared, or the link has been turned off.");

	private static long Ms(DateTime value) =>
		new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
}
