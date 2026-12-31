using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Vaults;

/// <summary>
/// Keeps the versions and the public link of a deleted file or folder for a short time, so that undoing brings them back, too.
/// Only undoing does: another file with the same name must not become public by itself.
/// </summary>
public class DeletedFiles(NotesDbContext db, TimeProvider time)
{
	public static readonly TimeSpan KeptFor = TimeSpan.FromDays(1);

	/// <summary>A folder can have thousands of files.</summary>
	private const int AtOnce = 200;

	private record Version(string Content, DateTime CreatedAt);
	private record Link(string Token, string? PasswordHash, DateTime CreatedAt);
	private record Belongings(List<Version> Versions, Link? Share);

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	/// <summary>Not saved: it belongs to the deletion.</summary>
	/// <param name="entries">A file, or a folder and all that is in it.</param>
	public async Task KeepAsync(IReadOnlyList<VaultEntry> entries, CancellationToken ct)
	{
		foreach (var some in entries.Chunk(AtOnce))
		{
			var vaultId = some[0].VaultId;
			var keys = some.Select(e => e.PathKey).ToList();
			var ids = some.Select(e => e.Id).ToList();
			// Of earlier files with these names.
			await db.DeletedFiles.Where(d => d.VaultId == vaultId && keys.Contains(d.PathKey)).ExecuteDeleteAsync(ct);
			var versions = (await db.Revisions.AsNoTracking().Where(r => ids.Contains(r.EntryId)).ToListAsync(ct)).ToLookup(r => r.EntryId);
			var shares = await db.PublicShares.AsNoTracking().Where(s => ids.Contains(s.EntryId)).ToDictionaryAsync(s => s.EntryId, ct);
			foreach (var entry in some)
			{
				var share = shares.GetValueOrDefault(entry.Id);
				if (share is null && !versions.Contains(entry.Id))
				{
					continue;
				}

				var belongings = new Belongings(versions[entry.Id].Select(r => new Version(r.Content, r.CreatedAt)).ToList(),
					share is null ? null : new Link(share.Token, share.PasswordHash, share.CreatedAt));
				db.DeletedFiles.Add(new DeletedFile
				{
					Id = Guid.NewGuid(), VaultId = vaultId, PathKey = entry.PathKey, DeletedAt = Now, Belongings = JsonSerializer.Serialize(belongings),
				});
			}
		}
	}

	/// <summary>For a file, or for a folder and all that is in it. Not saved. Does nothing for what nothing is kept of.</summary>
	public async Task BringBackAsync(VaultEntry entry, CancellationToken ct)
	{
		var prefix = entry.PathKey + "/";
		var until = Now - KeptFor;
		var kept = await db.DeletedFiles.Where(d => d.VaultId == entry.VaultId && d.DeletedAt > until
			&& (d.PathKey == entry.PathKey || d.PathKey.StartsWith(prefix))).ToListAsync(ct);
		foreach (var some in kept.Chunk(AtOnce))
		{
			var keys = some.Select(d => d.PathKey).ToList();
			var entries = await db.Entries.Where(e => e.VaultId == entry.VaultId && keys.Contains(e.PathKey)).ToDictionaryAsync(e => e.PathKey, ct);
			var ids = entries.Values.Select(e => e.Id).ToList();
			var shared = await db.PublicShares.Where(s => ids.Contains(s.EntryId)).Select(s => s.EntryId).ToHashSetAsync(ct);
			foreach (var one in some.Where(d => entries.ContainsKey(d.PathKey)))
			{
				db.DeletedFiles.Remove(one);
				GiveBack(entries[one.PathKey], JsonSerializer.Deserialize<Belongings>(one.Belongings)!, shared);
			}
		}
	}

	private void GiveBack(VaultEntry entry, Belongings belongings, HashSet<Guid> shared)
	{
		var (versions, share) = belongings;
		// The folder was locked or unlocked since: these can be read by everybody, or by nobody.
		var isEncrypted = LockedFolder.IsEncrypted(entry.Content);
		foreach (var version in versions.Where(v => LockedFolder.IsEncrypted(v.Content) == isEncrypted))
		{
			db.Revisions.Add(new EntryRevision { Id = Guid.NewGuid(), EntryId = entry.Id, Content = version.Content, CreatedAt = version.CreatedAt });
		}

		if (share is not null && !isEncrypted && !shared.Contains(entry.Id))
		{
			db.PublicShares.Add(new PublicShare { Id = Guid.NewGuid(), EntryId = entry.Id, Token = share.Token, PasswordHash = share.PasswordHash, CreatedAt = share.CreatedAt });
		}
	}

	/// <summary>A folder that gets locked leaves nothing behind that can be read.</summary>
	/// <param name="prefix">The folder's key, with a slash at the end.</param>
	public Task ForgetInAsync(Guid vaultId, string prefix, CancellationToken ct)
	{
		var folder = prefix.TrimEnd('/');
		return db.DeletedFiles.Where(d => d.VaultId == vaultId && (d.PathKey == folder || d.PathKey.StartsWith(prefix))).ExecuteDeleteAsync(ct);
	}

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
