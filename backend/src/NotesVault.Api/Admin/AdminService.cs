using System.Reflection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Data;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Admin;

public record AdminStatsDto(
	int Users,
	int Demos,
	int Admins,
	int DisabledUsers,
	int Vaults,
	int Files,
	int Folders,
	long StorageBytes,
	string Database,
	string Version,
	long StartedAt,
	long UptimeSeconds,
	bool AllowRegistration,
	int GitHubLinks,
	int GitHubFailing);

public record AdminUserDto(
	Guid Id,
	string Email,
	bool IsAdmin,
	bool IsDisabled,
	long? CreatedAt,
	long? LastSeenAt,
	int Vaults,
	int Files,
	long StorageBytes,
	long? StorageQuotaBytes);

public record AdminUserUpdate(bool? IsAdmin, bool? IsDisabled);

/// <param name="Bytes">The user's own limit; null uses the server default, 0 means no limit.</param>
public record StorageQuotaRequest(long? Bytes);

public record PasswordResetRequest(string? Password);

public record CreateUserRequest(string? Email, string? Password, bool IsAdmin);

/// <summary>What the admin panel shows and changes. Callers are already authorized as admins.</summary>
public class AdminService(
	NotesDbContext db,
	UserManager<AppUser> users,
	ServerSettingsService settings,
	IConfiguration config,
	TimeProvider time)
{
	private static readonly DateTimeOffset StartedAt = DateTimeOffset.UtcNow;

	public static string Version { get; } =
		typeof(AdminService).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
		?? "dev";

	public async Task<AdminStatsDto> GetStatsAsync(CancellationToken ct = default)
	{
		var now = time.GetUtcNow();
		var files = await db.Entries.CountAsync(e => e.Kind == EntryKind.File, ct);
		var folders = await db.Entries.CountAsync(e => e.Kind == EntryKind.Folder, ct);
		var storage = await db.Entries.SumAsync(e => (long?)e.Size, ct) ?? 0;

		return new AdminStatsDto(
			Users: await db.Users.CountAsync(u => u.DemoUntil == null, ct),
			Demos: await db.Users.CountAsync(u => u.DemoUntil != null, ct),
			Admins: await db.CountAdminsAsync(ct),
			DisabledUsers: await db.Users.CountAsync(u => u.IsDisabled, ct),
			Vaults: await db.Vaults.CountAsync(ct),
			Files: files,
			Folders: folders,
			StorageBytes: storage,
			Database: DatabaseSetup.ParseProvider(config["Database:Provider"]).ToString(),
			Version: Version,
			StartedAt: StartedAt.ToUnixTimeMilliseconds(),
			UptimeSeconds: (long)(now - StartedAt).TotalSeconds,
			AllowRegistration: (await settings.GetAsync(ct)).AllowRegistration,
			GitHubLinks: await db.GitHubLinks.CountAsync(ct),
			GitHubFailing: await db.GitHubLinks.CountAsync(l => l.LastSyncOk == false, ct));
	}

	public async Task<List<AdminUserDto>> ListUsersAsync(CancellationToken ct = default)
	{
		var adminIds = (await users.GetUsersInRoleAsync(Roles.Admin)).Select(u => u.Id).ToHashSet();
		var vaultCounts = await db.Vaults.GroupBy(v => v.OwnerId)
			.Select(g => new { g.Key, Count = g.Count() })
			.ToDictionaryAsync(x => x.Key, x => x.Count, ct);
		var usage = await db.Entries.Where(e => e.Kind == EntryKind.File)
			.GroupBy(e => e.Vault!.OwnerId)
			.Select(g => new { g.Key, Files = g.Count(), Bytes = g.Sum(e => e.Size) })
			.ToDictionaryAsync(x => x.Key, ct);

		// Demos come and go by themselves.
		var rows = await db.Users.AsNoTracking().Where(u => u.DemoUntil == null)
			.Select(u => new { u.Id, u.Email, u.IsDisabled, u.CreatedAt, u.LastSeenAt, u.StorageQuotaBytes })
			.ToListAsync(ct);

		return rows
			.OrderBy(u => u.Email, StringComparer.OrdinalIgnoreCase)
			.Select(u => new AdminUserDto(
				u.Id,
				u.Email ?? "",
				adminIds.Contains(u.Id),
				u.IsDisabled,
				u.CreatedAt?.ToUnixMs(),
				u.LastSeenAt?.ToUnixMs(),
				vaultCounts.GetValueOrDefault(u.Id),
				usage.TryGetValue(u.Id, out var used) ? used.Files : 0,
				usage.TryGetValue(u.Id, out var bytes) ? bytes.Bytes : 0,
				u.StorageQuotaBytes))
			.ToList();
	}

	public async Task UpdateUserAsync(Guid actingUserId, Guid userId, AdminUserUpdate update, CancellationToken ct = default)
	{
		var user = await FindAsync(userId);
		if (userId == actingUserId && (update.IsAdmin == false || update.IsDisabled == true))
		{
			throw new VaultException(VaultError.BadRequest, "You cannot remove your own admin rights or disable yourself.");
		}

		if (update.IsAdmin is { } isAdmin && isAdmin != await users.IsInRoleAsync(user, Roles.Admin))
		{
			(isAdmin ? await users.AddToRoleAsync(user, Roles.Admin) : await users.RemoveFromRoleAsync(user, Roles.Admin)).ThrowIfFailed();
		}

		if (update.IsDisabled is { } disabled && disabled != user.IsDisabled)
		{
			user.IsDisabled = disabled;
			user.DeleteAfter = null;
			// Lockout is what Identity's sign-in checks; a new security stamp ends the user's open sessions.
			(await users.SetLockoutEnabledAsync(user, true)).ThrowIfFailed();
			(await users.SetLockoutEndDateAsync(user, disabled ? DateTimeOffset.MaxValue : null)).ThrowIfFailed();
			(await users.UpdateSecurityStampAsync(user)).ThrowIfFailed();
		}
	}

	/// <summary>Sets one user's storage limit. Null uses the server default; 0 means no limit.</summary>
	public async Task SetQuotaAsync(Guid userId, long? bytes, CancellationToken ct = default)
	{
		var user = await FindAsync(userId);
		user.StorageQuotaBytes = bytes is { } b ? Math.Max(0, b) : null;
		(await users.UpdateAsync(user)).ThrowIfFailed();
	}

	/// <summary>Creates an account for someone, also when sign-ups are closed.</summary>
	public async Task<Guid> CreateUserAsync(CreateUserRequest request, CancellationToken ct = default)
	{
		var email = request.Email?.Trim() ?? "";
		if (!new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(email) || email.Length == 0)
		{
			throw new VaultException(VaultError.BadRequest, "Enter a valid email address.");
		}

		if (await users.FindByEmailAsync(email) is not null)
		{
			throw new VaultException(VaultError.Conflict, $"There is already an account for {email}.");
		}

		var user = new AppUser { Id = Guid.NewGuid(), UserName = email, Email = email };
		(await users.CreateAsync(user, request.Password ?? "")).ThrowIfFailed();
		if (request.IsAdmin)
		{
			(await users.AddToRoleAsync(user, Roles.Admin)).ThrowIfFailed();
		}

		return user.Id;
	}

	public async Task ResetPasswordAsync(Guid userId, string? password, CancellationToken ct = default)
	{
		var user = await FindAsync(userId);
		var token = await users.GeneratePasswordResetTokenAsync(user);
		(await users.ResetPasswordAsync(user, token, password ?? "")).ThrowIfFailed();
	}

	public async Task DeleteUserAsync(Guid actingUserId, Guid userId, CancellationToken ct = default)
	{
		if (userId == actingUserId)
		{
			throw new VaultException(VaultError.BadRequest, "You cannot delete your own account here.");
		}

		// Vaults, notes and history are removed by the database's cascading deletes.
		(await users.DeleteAsync(await FindAsync(userId))).ThrowIfFailed();
	}

	private async Task<AppUser> FindAsync(Guid userId) =>
		await users.FindByIdAsync(userId.ToString()) ?? throw new VaultException(VaultError.NotFound, "User not found.");
}
