using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Vaults;

/// <summary>
/// Keeps the versions and the public link of a deleted file for a short time, so that undoing brings them back, too.
/// Only undoing does: another file with the same name must not become public by itself.
/// </summary>
public class DeletedFiles(NotesDbContext db, TimeProvider time)
{
	public static readonly TimeSpan KeptFor = TimeSpan.FromDays(1);

	private record Version(string Content, DateTime CreatedAt);
	private record Link(string Token, string? PasswordHash, DateTime CreatedAt);
	private record Belongings(List<Version> Versions, Link? Share);

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	/// <summary>Not saved: it belongs to the deletion.</summary>
	public async Task KeepAsync(VaultEntry entry, CancellationToken ct)
	{
		// Of an earlier file with this name.
		await db.DeletedFiles.Where(d => d.VaultId == entry.VaultId && d.PathKey == entry.PathKey).ExecuteDeleteAsync(ct);
		var versions = await db.Revisions.AsNoTracking().Where(r => r.EntryId == entry.Id)
			.Select(r => new Version(r.Content, r.CreatedAt)).ToListAsync(ct);
		var share = await db.PublicShares.AsNoTracking().Where(s => s.EntryId == entry.Id)
			.Select(s => new Link(s.Token, s.PasswordHash, s.CreatedAt)).FirstOrDefaultAsync(ct);
		if (versions.Count == 0 && share is null)
		{
			return;
		}

		db.DeletedFiles.Add(new DeletedFile
		{
			Id = Guid.NewGuid(), VaultId = entry.VaultId, PathKey = entry.PathKey, DeletedAt = Now,
			Belongings = JsonSerializer.Serialize(new Belongings(versions, share)),
		});
	}

	/// <summary>Not saved. Does nothing when nothing is kept for this file.</summary>
	public async Task BringBackAsync(VaultEntry entry, CancellationToken ct)
	{
		var kept = await db.DeletedFiles.FirstOrDefaultAsync(d => d.VaultId == entry.VaultId && d.PathKey == entry.PathKey && d.DeletedAt > Now - KeptFor, ct);
		if (kept is null)
		{
			return;
		}

		db.DeletedFiles.Remove(kept);
		var (versions, share) = JsonSerializer.Deserialize<Belongings>(kept.Belongings)!;
		// The folder was locked or unlocked since: these can be read by everybody, or by nobody.
		var isEncrypted = LockedFolder.IsEncrypted(entry.Content);
		foreach (var version in versions.Where(v => LockedFolder.IsEncrypted(v.Content) == isEncrypted))
		{
			db.Revisions.Add(new EntryRevision { Id = Guid.NewGuid(), EntryId = entry.Id, Content = version.Content, CreatedAt = version.CreatedAt });
		}

		if (share is not null && !isEncrypted && !await db.PublicShares.AnyAsync(s => s.EntryId == entry.Id, ct))
		{
			db.PublicShares.Add(new PublicShare { Id = Guid.NewGuid(), EntryId = entry.Id, Token = share.Token, PasswordHash = share.PasswordHash, CreatedAt = share.CreatedAt });
		}
	}

	/// <summary>A folder that gets locked leaves nothing behind that can be read.</summary>
	/// <param name="prefix">The folder's key, with a slash at the end.</param>
	public Task ForgetInAsync(Guid vaultId, string prefix, CancellationToken ct) =>
		db.DeletedFiles.Where(d => d.VaultId == vaultId && d.PathKey.StartsWith(prefix)).ExecuteDeleteAsync(ct);

	public Task PurgeAsync(CancellationToken ct)
	{
		var until = Now - KeptFor;
		return db.DeletedFiles.Where(d => d.DeletedAt < until).ExecuteDeleteAsync(ct);
	}
}

public class DeletedFilesCleaner(IServiceScopeFactory scopes, TimeProvider time, ILogger<DeletedFilesCleaner> logger) : PeriodicWorker(time, logger)
{
	protected override TimeSpan Interval => TimeSpan.FromHours(1);

	protected override async Task RunOnceAsync(CancellationToken ct)
	{
		await using var scope = scopes.CreateAsyncScope();
		await scope.ServiceProvider.GetRequiredService<DeletedFiles>().PurgeAsync(ct);
	}
}
