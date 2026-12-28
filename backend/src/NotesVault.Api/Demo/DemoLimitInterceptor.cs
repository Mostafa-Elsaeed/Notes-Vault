using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Demo;

/// <summary>Keeps strangers from filling the disk: a demo account has little room. Every way to save a file goes through here.</summary>
public sealed class DemoLimitInterceptor(IHttpContextAccessor http) : SaveChangesInterceptor
{
	public const long MaxBytes = 20 * 1024 * 1024;
	public const int MaxEntries = 500;

	public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result,
		CancellationToken cancellationToken = default)
	{
		if (http.HttpContext?.User is { } user && user.IsDemo() && eventData.Context is NotesDbContext db)
		{
			await CheckAsync(db, VaultEndpoints.UserId(user), cancellationToken);
		}

		return result;
	}

	private static async Task CheckAsync(NotesDbContext db, Guid userId, CancellationToken ct)
	{
		var added = db.ChangeTracker.Entries<VaultEntry>().Where(e => e.State == EntityState.Added).ToList();
		var bytes = added.Sum(e => e.Entity.Size) + db.ChangeTracker.Entries<VaultEntry>().Where(e => e.State == EntityState.Modified)
			.Sum(e => e.Entity.Size - e.Property(x => x.Size).OriginalValue);
		if (added.Count == 0 && bytes <= 0)
		{
			return;
		}

		var mine = db.Entries.AsNoTracking().Where(e => e.Vault!.OwnerId == userId);
		if (await mine.CountAsync(ct) + added.Count > MaxEntries || (await mine.SumAsync(e => (long?)e.Size, ct) ?? 0) + bytes > MaxBytes)
		{
			throw new VaultException(VaultError.BadRequest,
				$"The demo is full: it holds {MaxEntries} files and {MaxBytes / 1024 / 1024} MB. Delete something, or create an account.");
		}
	}
}
