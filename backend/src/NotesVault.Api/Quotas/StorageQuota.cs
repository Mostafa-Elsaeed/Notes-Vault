using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Quotas;

/// <summary>
/// How much each user may store. The limit is their own (set by an admin), else a server-wide default, else none. It is a
/// per-server policy and is not sent to linked servers. Demo accounts keep their own, stricter limit.
/// </summary>
public static class StorageQuota
{
	/// <summary>Server setting with the default limit in bytes; the admin panel can change it.</summary>
	public const string DefaultSetting = "storage.quotaBytes";

	/// <summary>Environment default for that setting, e.g. <c>Quota__DefaultBytes=1073741824</c> for 1 GB.</summary>
	public const string DefaultConfig = "Quota:DefaultBytes";

	public static IServiceCollection AddStorageQuota(this IServiceCollection services) =>
		services.AddSingleton<StorageQuotaInterceptor>();

	/// <summary>The limit for a user: their own if set (0 means no limit), else the server default. 0 or less means no limit.</summary>
	public static long Effective(long? userLimit, long serverDefault) => userLimit ?? serverDefault;

	/// <summary>A size for the user, in whole GB or MB.</summary>
	public static string Human(long bytes) =>
		bytes >= 1024L * 1024 * 1024
			? $"{(double)bytes / (1024 * 1024 * 1024):0.##} GB"
			: $"{bytes / (1024 * 1024)} MB";

	/// <summary>How many bytes this user stores now, across all their vaults.</summary>
	public static async Task<long> UsedBytesAsync(NotesDbContext db, Guid userId, CancellationToken ct) =>
		await db.Entries.AsNoTracking().Where(e => e.Vault!.OwnerId == userId).SumAsync(e => (long?)e.Size, ct) ?? 0;

	/// <summary>This user's limit in bytes: their own if set, else the server default. 0 or less means no limit.</summary>
	public static async Task<long> LimitAsync(NotesDbContext db, IConfiguration config, Guid userId, CancellationToken ct)
	{
		var own = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.StorageQuotaBytes).FirstOrDefaultAsync(ct);
		return Effective(own, await ServerDefaultAsync(db, config, ct));
	}

	/// <summary>The server-wide default limit: the admin setting if present, else the environment default.</summary>
	public static async Task<long> ServerDefaultAsync(NotesDbContext db, IConfiguration config, CancellationToken ct)
	{
		var stored = (await db.ServerSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Key == DefaultSetting, ct))?.Value;
		return long.TryParse(stored, out var v) ? v : config.GetValue(DefaultConfig, 0L);
	}
}

/// <summary>Refuses a save that would put a user over their storage limit. Every way to store a file goes through here.</summary>
public sealed class StorageQuotaInterceptor(IHttpContextAccessor http, IConfiguration config) : SaveChangesInterceptor
{
	public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result,
		CancellationToken cancellationToken = default)
	{
		if (http.HttpContext?.User is { } user
			&& user.FindFirstValue(ClaimTypes.NameIdentifier) is { Length: > 0 } idText
			&& Guid.TryParse(idText, out var userId)
			// Demo accounts are limited separately, and tighter.
			&& !user.IsDemo()
			&& eventData.Context is NotesDbContext db)
		{
			await CheckAsync(db, userId, cancellationToken);
		}

		return result;
	}

	private async Task CheckAsync(NotesDbContext db, Guid userId, CancellationToken ct)
	{
		// Only a save that stores more bytes can cross the limit; a delete or a rename cannot.
		var bytes = db.ChangeTracker.Entries<VaultEntry>().Where(e => e.State == EntityState.Added).Sum(e => e.Entity.Size)
			+ db.ChangeTracker.Entries<VaultEntry>().Where(e => e.State == EntityState.Modified)
				.Sum(e => e.Entity.Size - e.Property(x => x.Size).OriginalValue);
		if (bytes <= 0)
		{
			return;
		}

		var limit = await StorageQuota.LimitAsync(db, config, userId, ct);
		if (limit <= 0)
		{
			return;
		}

		var used = await StorageQuota.UsedBytesAsync(db, userId, ct);
		if (used + bytes > limit)
		{
			throw new VaultException(VaultError.BadRequest,
				$"Your storage is full: the limit is {StorageQuota.Human(limit)}. Delete something to make room.");
		}
	}
}
