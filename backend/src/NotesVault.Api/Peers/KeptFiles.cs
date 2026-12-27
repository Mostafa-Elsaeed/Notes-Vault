using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

public record KeptFileDto(Guid Id, string VaultName, string Path, long Size, long KeptAt, long Until, string Reason);

public record RestoredDto(Guid VaultId, string Path);

/// <summary>Files that a one-way sync removed from this server. Everybody sees their own, and can put them back.</summary>
public class KeptFileService(NotesDbContext db, VaultService vaults, TimeProvider time)
{
	public async Task<List<KeptFileDto>> ListAsync(Guid userId, CancellationToken ct)
	{
		var rows = await db.KeptFiles.AsNoTracking().Where(k => k.OwnerId == userId)
			.OrderByDescending(k => k.KeptAt).ThenBy(k => k.Path)
			.Select(k => new { k.Id, k.VaultName, k.Path, k.Size, k.KeptAt, k.Reason }).ToListAsync(ct);
		return rows.Select(k => new KeptFileDto(k.Id, k.VaultName, k.Path, k.Size, Ms(k.KeptAt), Ms(k.KeptAt + PeerApplier.KeepFor),
			k.Reason == KeptReason.Reverted ? "reverted" : "deleted")).ToList();
	}

	public async Task<RestoredDto> RestoreAsync(Guid userId, Guid id, CancellationToken ct)
	{
		var file = await FindAsync(userId, id, ct);
		var vaultId = await VaultForAsync(userId, file, ct);
		if (LockedFolder.IsEncrypted(file.Content) || LockedFolder.IsEncrypted(file.BinaryContent))
		{
			await BringLockAsync(userId, vaultId, file, ct);
		}

		var path = file.Path;
		for (var n = 2; await vaults.FindEntryAsync(vaultId, path, ct) is not null; n++)
		{
			var folder = VaultPath.Parent(file.Path);
			var name = $"{Path.GetFileNameWithoutExtension(file.Path)} ({n}){Path.GetExtension(file.Path)}";
			path = folder is null ? name : $"{folder}/{name}";
		}

		await WriteAsync(userId, vaultId, path, file, ct);
		return new RestoredDto(vaultId, path);
	}

	public async Task DeleteAsync(Guid userId, Guid id, CancellationToken ct)
	{
		if (await db.KeptFiles.Where(k => k.Id == id && k.OwnerId == userId).ExecuteDeleteAsync(ct) == 0)
		{
			throw NotFound();
		}
	}

	/// <summary>Deletes for good what was kept long enough.</summary>
	public async Task PurgeAsync(CancellationToken ct)
	{
		var now = time.GetUtcNow().UtcDateTime;
		var before = now - PeerApplier.KeepFor;
		await db.KeptFiles.Where(k => k.KeptAt < before).ExecuteDeleteAsync(ct);

		var admins = db.UserRoles.Where(r => db.Roles.Any(x => x.Id == r.RoleId && x.Name == Roles.Admin)).Select(r => r.UserId);
		foreach (var user in await db.Users.Where(u => u.IsDisabled && u.DeleteAfter < now && !admins.Contains(u.Id)).ToListAsync(ct))
		{
			await db.PeerEntryBases.Where(b => db.Entries.Any(e => e.Id == b.EntryId && e.Vault!.OwnerId == user.Id)
				|| db.Vaults.Any(v => v.Id == b.EntryId && v.OwnerId == user.Id)).ExecuteDeleteAsync(ct);
			db.Users.Remove(user);
			await db.SaveChangesAsync(ct);
		}
	}

	private async Task<Guid> VaultForAsync(Guid userId, KeptFile file, CancellationToken ct)
	{
		// The vault itself, the one made for the first file that was put back, or a new one.
		var vault = await db.Vaults.AsNoTracking().FirstOrDefaultAsync(v => v.OwnerId == userId && v.Id == file.VaultId, ct)
			?? await db.Vaults.AsNoTracking().FirstOrDefaultAsync(v => v.OwnerId == userId && v.Name == file.VaultName, ct);
		return vault?.Id ?? (await vaults.CreateVaultAsync(userId, file.VaultName, ct)).Id;
	}

	/// <summary>An encrypted file is of no use without the key of its folder.</summary>
	private async Task BringLockAsync(Guid userId, Guid vaultId, KeptFile file, CancellationToken ct)
	{
		var markers = VaultPath.Ancestors(file.Path).Select(a => a + LockedFolder.MarkerSuffix).Reverse().ToList();
		foreach (var marker in markers)
		{
			if (await vaults.FindEntryAsync(vaultId, marker, ct) is not null)
			{
				return;
			}
		}

		var kept = await db.KeptFiles.Where(k => k.OwnerId == userId && k.VaultId == file.VaultId && markers.Contains(k.Path))
			.OrderByDescending(k => k.KeptAt).FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.BadRequest, "This file is encrypted, and the lock of its folder is gone. It cannot be opened any more.");
		await WriteAsync(userId, vaultId, kept.Path, kept, ct);
	}

	private async Task WriteAsync(Guid userId, Guid vaultId, string path, KeptFile file, CancellationToken ct)
	{
		if (file.BinaryContent is { } bytes)
		{
			await vaults.WriteBinaryAsync(userId, vaultId, path, bytes, ct);
		}
		else
		{
			await vaults.WriteTextAsync(userId, vaultId, path, file.Content, null, ct);
		}

		await db.KeptFiles.Where(k => k.Id == file.Id).ExecuteDeleteAsync(ct);
	}

	private async Task<KeptFile> FindAsync(Guid userId, Guid id, CancellationToken ct) =>
		await db.KeptFiles.AsNoTracking().FirstOrDefaultAsync(k => k.Id == id && k.OwnerId == userId, ct) ?? throw NotFound();

	private static VaultException NotFound() => new(VaultError.NotFound, "This file is not kept any more.");

	private static long Ms(DateTime value) =>
		new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
}

public static class KeptFileEndpoints
{
	public static void MapKeptFiles(this IEndpointRouteBuilder app)
	{
		var kept = app.MapGroup("/api/kept").RequireAuthorization().WithTags("Kept files");
		kept.MapGet("/", (ClaimsPrincipal user, KeptFileService svc, CancellationToken ct) => svc.ListAsync(UserId(user), ct));
		kept.MapPost("/{id:guid}/restore", (Guid id, ClaimsPrincipal user, KeptFileService svc, CancellationToken ct) =>
			svc.RestoreAsync(UserId(user), id, ct));
		kept.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, KeptFileService svc, CancellationToken ct) =>
		{
			await svc.DeleteAsync(UserId(user), id, ct);
			return Results.NoContent();
		});
	}

	private static Guid UserId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
