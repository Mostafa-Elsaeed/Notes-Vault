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

public record ShareDto(string Path, string Token, bool HasPassword, long CreatedAt);

public record UnlockRequest(string? Password);

/// <summary>What a visitor gets. A locked note says nothing about itself, not even its title.</summary>
public record PublicNoteDto(bool Locked, string? Title = null, string? Content = null, long? ModifiedAt = null,
	Dictionary<string, string>? Images = null);

/// <summary>Public links to single notes. Nothing but the note and the images it embeds can be reached through one.</summary>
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
			.Select(s => new { s.Entry!.Path, s.Token, HasPassword = s.PasswordHash != null, s.CreatedAt })
			.ToListAsync(ct);
		return rows.Select(s => new ShareDto(s.Path, s.Token, s.HasPassword, Ms(s.CreatedAt))).ToList();
	}

	/// <summary>Shares a note, or changes the password of its existing link (the link itself stays the same).</summary>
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
		if (entry.Kind != EntryKind.File || !entry.IsText || !key.EndsWith(".md", StringComparison.Ordinal)
			|| key.Split('/').Any(s => s.StartsWith('.')))
		{
			throw new VaultException(VaultError.BadRequest, "Only notes can be shared.");
		}

		await vaults.EnsureNotLockedAsync(vaultId, path, ct);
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
			throw new VaultException(VaultError.Conflict, "The note was just shared or deleted elsewhere. Try again.");
		}

		return new ShareDto(entry.Path, share.Token, share.PasswordHash is not null, Ms(share.CreatedAt));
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
		var text = ShareContent.PublicText(entry.Content ?? "");
		var images = (await EmbeddedImagesAsync(entry, text, ct))
			.ToDictionary(i => i.Key, i => $"/api/public/shares/{share.Token}/images/{i.Value}");
		return new PublicNoteDto(false, Path.GetFileNameWithoutExtension(entry.Path), text, Ms(entry.ModifiedAt), images);
	}

	/// <summary>An image, only while the shared note embeds it.</summary>
	public async Task<(byte[] Bytes, string Path)> ReadImageAsync(string token, string? ticket, Guid imageId, CancellationToken ct)
	{
		var share = await FindAsync(token, ct);
		if (!IsUnlocked(share, ticket)
			|| !(await EmbeddedImagesAsync(share.Entry!, ShareContent.PublicText(share.Entry!.Content ?? ""), ct)).ContainsValue(imageId))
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
			.Where(f => ShareContent.IsImage(f.Path) && !f.Path.Split('/').Any(s => s.StartsWith('.')))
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

	private static VaultException NotShared() => new(VaultError.NotFound, "This note is not shared, or the link has been turned off.");

	private static long Ms(DateTime value) =>
		new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
}
