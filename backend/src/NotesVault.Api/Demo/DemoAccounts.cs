using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Demo;

/// <summary>Accounts for trying Quanta: each visitor gets an own one, and it is deleted after a day with everything in it.</summary>
public class DemoAccounts(NotesDbContext db, UserManager<AppUser> users, DemoVault vault, TimeProvider time)
{
	public static readonly TimeSpan Lifetime = TimeSpan.FromHours(24);

	/// <summary>When all places are taken, a demo that nobody has looked at for this long makes room.</summary>
	public static readonly TimeSpan IdleAfter = TimeSpan.FromHours(1);

	public const int MaxAccounts = 100;

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	public async Task<AppUser> CreateAsync(CancellationToken ct = default)
	{
		await PurgeAsync(ct);
		if (await db.Users.CountAsync(u => u.DemoUntil != null, ct) >= MaxAccounts)
		{
			throw new VaultException(VaultError.Conflict, "Too many people are trying the demo right now. Please come back in an hour.");
		}

		var id = Guid.NewGuid();
		// ".invalid" can never be a real address. Without a password, only the session made now can use the account.
		var name = $"demo-{id.ToString("N")[..8]}@quanta.invalid";
		var user = new AppUser { Id = id, UserName = name, Email = name, CreatedAt = Now, LastSeenAt = Now, DemoUntil = Now + Lifetime };
		(await users.CreateAsync(user)).ThrowIfFailed();
		await vault.CreateAsync(id, ct);
		return user;
	}

	/// <summary>Deletes the demos whose time is over and, when all places are taken, those that nobody uses any more.</summary>
	public async Task PurgeAsync(CancellationToken ct = default)
	{
		var now = Now;
		var idle = now - IdleAfter;
		var full = await db.Users.CountAsync(u => u.DemoUntil != null, ct) >= MaxAccounts;
		// The vaults and notes go with their owner, by the cascading deletes of the database.
		db.Users.RemoveRange(await db.Users.Where(u => u.DemoUntil != null && (u.DemoUntil < now || (full && u.LastSeenAt < idle))).ToListAsync(ct));
		await db.SaveChangesAsync(ct);
	}
}

/// <summary>Deletes old demos also when nobody starts a new one.</summary>
public class DemoCleaner(IServiceScopeFactory scopes, TimeProvider time, ILogger<DemoCleaner> logger) : PeriodicWorker(time, logger)
{
	protected override TimeSpan Interval => TimeSpan.FromMinutes(10);

	protected override async Task RunOnceAsync(CancellationToken ct)
	{
		await using var scope = scopes.CreateAsyncScope();
		await scope.ServiceProvider.GetRequiredService<DemoAccounts>().PurgeAsync(ct);
	}
}
