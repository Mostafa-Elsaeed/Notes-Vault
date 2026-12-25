using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Live;

/// <summary>
/// Announces every saved change of a file or folder, whoever made it: an app, GitHub sync, a linked server, an AI app or a
/// background job. Changes made with ExecuteUpdate or ExecuteDelete are not seen here, so files are never changed that way.
/// </summary>
public sealed class VaultFeedInterceptor(VaultFeed feed) : SaveChangesInterceptor
{
	private sealed class Pending
	{
		public readonly List<VaultEntry> Changed = [];
		public readonly List<(Guid VaultId, RenamedDto Paths)> Renamed = [];
		public readonly HashSet<Guid> Removed = [];
	}

	private readonly ConditionalWeakTable<DbContext, Pending> _pending = [];

	public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
	{
		Collect(eventData.Context);
		return result;
	}

	public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result,
		CancellationToken cancellationToken = default)
	{
		Collect(eventData.Context);
		return ValueTask.FromResult(result);
	}

	public override int SavedChanges(SaveChangesCompletedEventData eventData, int result)
	{
		Announce(eventData.Context);
		return result;
	}

	public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result,
		CancellationToken cancellationToken = default)
	{
		Announce(eventData.Context);
		return ValueTask.FromResult(result);
	}

	private void Collect(DbContext? db)
	{
		if (db is null)
		{
			return;
		}

		// Also drops what a failed save has left.
		var pending = new Pending();
		_pending.AddOrUpdate(db, pending);
		foreach (var entry in db.ChangeTracker.Entries<VaultEntry>())
		{
			switch (entry.State)
			{
				case EntityState.Added:
					pending.Changed.Add(entry.Entity);
					break;
				case EntityState.Modified:
					pending.Changed.Add(entry.Entity);
					var before = entry.Property(e => e.Path).OriginalValue;
					if (before != entry.Entity.Path)
					{
						pending.Renamed.Add((entry.Entity.VaultId, new RenamedDto(before, entry.Entity.Path)));
					}

					break;
				case EntityState.Deleted:
					pending.Removed.Add(entry.Entity.VaultId);
					break;
			}
		}
	}

	private void Announce(DbContext? db)
	{
		if (db is null || !_pending.TryGetValue(db, out var pending))
		{
			return;
		}

		_pending.Remove(db);
		foreach (var vaultId in pending.Changed.Select(e => e.VaultId).Union(pending.Removed))
		{
			feed.Publish(vaultId,
				pending.Changed.Where(e => e.VaultId == vaultId).Select(VaultService.ToStatDto).ToList(),
				pending.Renamed.Where(r => r.VaultId == vaultId).Select(r => r.Paths).ToList(),
				pending.Removed.Contains(vaultId));
		}
	}
}
