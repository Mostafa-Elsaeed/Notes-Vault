using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Preferences;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Reminders;

/// <param name="At">Milliseconds since 1970.</param>
public record ReminderItem(long At, string? Title, string? Path);

public record RemindersRequest(List<ReminderItem>? Items);

public record ReminderDto(Guid Id, Guid VaultId, long At, string Title, string Path);

public record PushDeviceRequest(string? Endpoint, PushKeys? Keys);

/// <summary>Keeps when to remind whom, and on which devices.</summary>
public class ReminderService(NotesDbContext db, VaultService vaults, PushSender push, TimeProvider time)
{
	/// <summary>The next ones of a vault. The app sends the list again long before they have passed.</summary>
	public const int MaxPerVault = 500;

	public const int MaxDevices = 20;

	private const int MaxTitle = 300;

	/// <summary>When the server was off, what it has missed is still said within this time.</summary>
	private static readonly TimeSpan Late = TimeSpan.FromHours(12);

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	/// <summary>Replaces the reminders of a vault. What was sent already does not come again.</summary>
	public async Task SetAsync(Guid userId, Guid vaultId, RemindersRequest request, CancellationToken ct)
	{
		await vaults.GetVaultAsync(userId, vaultId, ct);
		var items = request.Items ?? [];
		if (items.Count > MaxPerVault)
		{
			throw new VaultException(VaultError.BadRequest, $"At most {MaxPerVault} reminders.");
		}

		var locked = await vaults.LockedPrefixesAsync(vaultId, ct);
		var now = Now;
		var wanted = items
			.Where(i => !string.IsNullOrWhiteSpace(i.Title) && i.At > 0 && i.At < DateTimeOffset.MaxValue.ToUnixTimeMilliseconds())
			.Select(i => (At: DateTimeOffset.FromUnixTimeMilliseconds(i.At).UtcDateTime, Title: Cut(i.Title!.Trim()), Path: VaultPath.Normalize(i.Path)))
			.Where(i => i.At > now - Late && !locked.Any(prefix => VaultPath.Key(i.Path).StartsWith(prefix, StringComparison.Ordinal)))
			.ToHashSet();

		foreach (var old in await db.Reminders.Where(r => r.VaultId == vaultId).ToListAsync(ct))
		{
			var isWanted = wanted.Remove((old.At, old.Title, old.Path));
			if (old.SentAt is null ? !isWanted : old.SentAt < now - TimeSpan.FromDays(1))
			{
				db.Reminders.Remove(old);
			}
		}

		// One that is over was missed by nobody: it was written down too late.
		db.Reminders.AddRange(wanted.Where(i => i.At > now)
			.Select(i => new Reminder { Id = Guid.NewGuid(), VaultId = vaultId, At = i.At, Title = i.Title, Path = i.Path }));
		await db.SaveChangesAsync(ct);
	}

	/// <summary>What is still to come in all vaults, for the Android app, which shows them by itself.</summary>
	public async Task<List<ReminderDto>> ListAsync(Guid userId, CancellationToken ct)
	{
		if ((await db.WhoTurnedOffAsync(Features.Reminders, ct)).Contains(userId))
		{
			return [];
		}

		var now = Now;
		var found = await db.Reminders.AsNoTracking().Where(r => r.Vault!.OwnerId == userId && r.At > now).OrderBy(r => r.At).ThenBy(r => r.Id)
			.Take(MaxPerVault).ToListAsync(ct);
		return found.ConvertAll(r => new ReminderDto(r.Id, r.VaultId, r.At.ToUnixMs(), r.Title, r.Path));
	}

	public Task<int> CountDevicesAsync(Guid userId, CancellationToken ct) => db.PushDevices.CountAsync(d => d.UserId == userId, ct);

	/// <summary>A browser belongs to whoever has signed up with it last.</summary>
	public async Task AddDeviceAsync(Guid userId, PushDeviceRequest request, CancellationToken ct)
	{
		if (request.Endpoint is not { Length: <= 2000 } || !Uri.TryCreate(request.Endpoint, UriKind.Absolute, out var uri)
			|| uri.Scheme != Uri.UriSchemeHttps || uri.UserInfo.Length > 0 || request.Keys?.P256dh is null || request.Keys.Auth is null || !request.Keys.AreValid())
		{
			throw new VaultException(VaultError.BadRequest, "This is not the address of a browser.");
		}

		var hash = Hash(request.Endpoint);
		var device = await db.PushDevices.FirstOrDefaultAsync(d => d.EndpointHash == hash, ct);
		if (device is null)
		{
			var others = await db.PushDevices.Where(d => d.UserId == userId).OrderBy(d => d.CreatedAt).ThenBy(d => d.Id).ToListAsync(ct);
			db.PushDevices.RemoveRange(others.Take(others.Count - MaxDevices + 1));
			device = new PushDevice { Id = Guid.NewGuid(), Endpoint = request.Endpoint, EndpointHash = hash, EncryptedKeys = "", CreatedAt = Now };
			db.PushDevices.Add(device);
		}

		device.UserId = userId;
		device.EncryptedKeys = push.Protect(request.Keys);
		await db.SaveChangesAsync(ct);
	}

	public async Task RemoveDeviceAsync(Guid userId, string? endpoint, CancellationToken ct)
	{
		if (await FindDeviceAsync(userId, endpoint, ct) is { } device)
		{
			db.PushDevices.Remove(device);
			await db.SaveChangesAsync(ct);
		}
	}

	public async Task TestAsync(Guid userId, string? endpoint, CancellationToken ct)
	{
		var device = await FindDeviceAsync(userId, endpoint, ct) ?? throw new VaultException(VaultError.NotFound, "This device does not get reminders yet.");
		var isSent = await push.SendAsync(device, new PushMessage("Reminders work on this device"), ct);
		await db.SaveChangesAsync(ct);
		if (!isSent)
		{
			throw new VaultException(VaultError.BadRequest, "The reminder could not be sent. Turn reminders off and on again, or try later.");
		}
	}

	/// <summary>Sends what is due. Marked first: twice would be worse than once too few.</summary>
	public async Task SendDueAsync(CancellationToken ct)
	{
		var now = Now;
		var due = await db.Reminders.Include(r => r.Vault).Where(r => r.SentAt == null && r.At <= now && !r.Vault!.Owner!.IsDisabled)
			.OrderBy(r => r.At).ThenBy(r => r.Id).Take(MaxPerVault).ToListAsync(ct);
		if (due.Count == 0)
		{
			return;
		}

		due.ForEach(r => r.SentAt = now);
		await db.SaveChangesAsync(ct);
		var owners = due.Select(r => r.Vault!.OwnerId).Distinct().ToList();
		var isOff = await db.WhoTurnedOffAsync(Features.Reminders, ct);
		var devices = (await db.PushDevices.Where(d => owners.Contains(d.UserId)).ToListAsync(ct)).Where(d => !isOff.Contains(d.UserId)).ToLookup(d => d.UserId);
		foreach (var r in due.Where(r => r.At > now - Late))
		{
			foreach (var device in devices[r.Vault!.OwnerId].Where(d => db.Entry(d).State != EntityState.Deleted))
			{
				await push.SendAsync(device, new PushMessage(r.Title, r.At.ToUnixMs(), r.VaultId, r.Path), ct);
			}
		}

		await db.SaveChangesAsync(ct);
	}

	private Task<PushDevice?> FindDeviceAsync(Guid userId, string? endpoint, CancellationToken ct)
	{
		var hash = Hash(endpoint ?? "");
		return db.PushDevices.FirstOrDefaultAsync(d => d.UserId == userId && d.EndpointHash == hash, ct);
	}

	private static string Hash(string endpoint) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(endpoint)));

	/// <summary>Never in the middle of an emoji.</summary>
	private static string Cut(string title) =>
		title.Length <= MaxTitle ? title : title[..(char.IsHighSurrogate(title[MaxTitle - 1]) ? MaxTitle - 1 : MaxTitle)];
}
