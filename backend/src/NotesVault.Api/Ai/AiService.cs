using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Ai;

/// <summary>AI settings: the server's mode, the shared connection and each user's own.</summary>
public class AiService(NotesDbContext db, ServerSettingsService settings, IConfiguration config, IDataProtectionProvider protection)
{
	private const string ModeKey = "ai.mode";
	private const string AllowCustomUrlKey = "ai.allowCustomUrl";

	/// <summary>The id of the connection shared by everyone; a user's own has the user's id.</summary>
	private static readonly Guid SharedId = Guid.Empty;

	private IDataProtector Protector => protection.CreateProtector("NotesVault.Ai.Key");

	// ---------- admin ----------

	public async Task<AiAdminDto> GetAdminAsync(CancellationToken ct) =>
		new(await ModeAsync(ct), await AllowCustomUrlAsync(ct), ToDto(await FindAsync(SharedId, ct)));

	public async Task<AiAdminDto> UpdateAdminAsync(AiAdminRequest request, CancellationToken ct)
	{
		if (!AiModes.All.Contains(request.Mode))
		{
			throw new VaultException(VaultError.BadRequest, "Unknown AI mode.");
		}

		await settings.SetAsync(ModeKey, request.Mode!, ct);
		await settings.SetAsync(AllowCustomUrlKey, request.AllowCustomUrl ? "true" : "false", ct);
		await db.SaveChangesAsync(ct);
		return await GetAdminAsync(ct);
	}

	// ---------- users ----------

	public async Task<AiStatusDto> GetStatusAsync(Guid userId, CancellationToken ct)
	{
		var mode = await ModeAsync(ct);
		var allowCustomUrl = await AllowCustomUrlAsync(ct);
		var own = await FindAsync(userId, ct);
		var used = mode switch
		{
			AiModes.Shared => await FindAsync(SharedId, ct),
			AiModes.Personal when own is not null && (own.Provider != AiProviders.Custom || allowCustomUrl) => own,
			_ => null,
		};
		return new AiStatusDto(mode, used is not null, used?.Provider, used?.Model, allowCustomUrl, ToDto(own),
			await ReadsHandwritingAsync(userId, ct));
	}

	public Task<bool> ReadsHandwritingAsync(Guid userId, CancellationToken ct) =>
		db.Users.Where(u => u.Id == userId).Select(u => u.ReadHandwriting).FirstOrDefaultAsync(ct);

	/// <summary>Not through the change tracker: linked servers have their own setting, so there is nothing to sync.</summary>
	public Task SetReadHandwritingAsync(Guid userId, bool on, CancellationToken ct) =>
		db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(u => u.SetProperty(x => x.ReadHandwriting, on), ct);

	/// <summary>The connection a user's requests go through.</summary>
	public async Task<AiTarget> GetTargetAsync(Guid userId, CancellationToken ct)
	{
		var status = await GetStatusAsync(userId, ct);
		if (!status.Available)
		{
			throw new VaultException(VaultError.BadRequest, status.Mode switch
			{
				AiModes.Off => "AI is turned off on this server.",
				AiModes.Shared => "The admin has not set up the AI connection yet.",
				_ => "Set up your AI connection in Settings → AI first.",
			});
		}

		var row = (await FindAsync(status.Mode == AiModes.Shared ? SharedId : userId, ct))!;
		return new AiTarget(row.Provider, row.BaseUrl, row.Model, Decrypt(row));
	}

	// ---------- connections (userId null: the shared one) ----------

	public async Task<AiConnectionDto> SaveAsync(Guid? userId, AiConnectionRequest request, CancellationToken ct)
	{
		var target = await ResolveAsync(userId, request, ct);
		if (target.Model.Length is 0 or > 200)
		{
			throw new VaultException(VaultError.BadRequest, "Choose a model.");
		}

		var row = await db.AiConnections.FirstOrDefaultAsync(c => c.Id == (userId ?? SharedId), ct);
		if (row is null)
		{
			row = new AiConnection { Id = userId ?? SharedId, UserId = userId, Provider = "", BaseUrl = "", Model = "" };
			db.AiConnections.Add(row);
		}

		row.Provider = target.Provider;
		row.BaseUrl = target.BaseUrl;
		row.Model = target.Model;
		row.EncryptedKey = target.ApiKey is null ? null : Protector.Protect(target.ApiKey);
		await db.SaveChangesAsync(ct);
		return ToDto(row)!;
	}

	public Task RemoveAsync(Guid? userId, CancellationToken ct) =>
		db.AiConnections.Where(c => c.Id == (userId ?? SharedId)).ExecuteDeleteAsync(ct);

	/// <summary>Checks a connection from the settings form, filling in the stored key when none was typed.</summary>
	public async Task<AiTarget> ResolveAsync(Guid? userId, AiConnectionRequest request, CancellationToken ct)
	{
		if (!AiProviders.IsKnown(request.Provider))
		{
			throw new VaultException(VaultError.BadRequest, "Unknown AI provider.");
		}

		var provider = request.Provider!;
		if (userId is not null)
		{
			if (await ModeAsync(ct) != AiModes.Personal)
			{
				throw new VaultException(VaultError.BadRequest, "This server does not use personal AI keys.");
			}

			// The server makes the request, so a free choice of address would let users reach its internal network.
			if (provider == AiProviders.Custom && !await AllowCustomUrlAsync(ct))
			{
				throw new VaultException(VaultError.BadRequest, "The admin does not allow own AI server addresses.");
			}
		}

		var baseUrl = AiProviders.BaseUrl(provider) ?? CleanUrl(request.BaseUrl);
		var key = request.ApiKey?.Trim();
		if (string.IsNullOrEmpty(key))
		{
			// A stored key is only ever sent to the address it was saved for.
			var stored = await FindAsync(userId ?? SharedId, ct);
			key = stored is not null && stored.Provider == provider && stored.BaseUrl == baseUrl ? Decrypt(stored) : null;
		}

		if (key is null && provider != AiProviders.Custom)
		{
			throw new VaultException(VaultError.BadRequest, "Enter the API key.");
		}

		if (key is not null && (key.Length > 1000 || key.Any(c => c is <= ' ' or > '~')))
		{
			throw new VaultException(VaultError.BadRequest, "That does not look like an API key.");
		}

		return new AiTarget(provider, baseUrl, request.Model?.Trim() ?? "", key);
	}

	private static string CleanUrl(string? raw)
	{
		if (!Uri.TryCreate(raw?.Trim(), UriKind.Absolute, out var url) || url.Scheme is not ("http" or "https")
			|| url.UserInfo.Length > 0 || url.Query.Length > 0 || url.Fragment.Length > 0 || url.AbsoluteUri.Length > 500)
		{
			throw new VaultException(VaultError.BadRequest, "Enter the server's address, for example http://localhost:11434/v1.");
		}

		return url.AbsoluteUri.TrimEnd('/');
	}

	private string? Decrypt(AiConnection row)
	{
		try
		{
			return row.EncryptedKey is null ? null : Protector.Unprotect(row.EncryptedKey);
		}
		catch (CryptographicException)
		{
			throw new VaultException(VaultError.BadRequest, "The stored AI key can no longer be read. Enter it again in the settings.");
		}
	}

	private Task<AiConnection?> FindAsync(Guid id, CancellationToken ct) =>
		db.AiConnections.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct);

	private async Task<string> ModeAsync(CancellationToken ct)
	{
		var mode = await settings.GetValueAsync(ModeKey, ct) ?? config["Ai:Mode"]?.ToLowerInvariant();
		return AiModes.All.Contains(mode) ? mode! : AiModes.Personal;
	}

	private async Task<bool> AllowCustomUrlAsync(CancellationToken ct) => await settings.GetValueAsync(AllowCustomUrlKey, ct) == "true";

	private static AiConnectionDto? ToDto(AiConnection? row) =>
		row is null ? null : new(row.Provider, row.Provider == AiProviders.Custom ? row.BaseUrl : null, row.Model, row.EncryptedKey is not null);
}
