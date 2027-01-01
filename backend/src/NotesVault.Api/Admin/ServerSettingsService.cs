using System.Globalization;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Ai;
using NotesVault.Api.Quotas;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Admin;

/// <summary>Server-wide settings. Environment variables give the defaults; the admin panel can override them.</summary>
/// <param name="StorageQuotaBytes">Default storage a user may have; 0 means no limit. A user's own limit overrides it.</param>
public record ServerSettingsDto(bool AllowRegistration, bool GitHubSyncEnabled = true, bool PeerSyncEnabled = true, bool PluginsEnabled = true,
	bool SharingEnabled = true, bool McpEnabled = true, bool ClipperEnabled = true, long StorageQuotaBytes = 0);

public class ServerSettingsService(NotesDbContext db, IConfiguration config)
{
	private const string AllowRegistrationKey = "auth.allowRegistration";
	private const string AiModeKey = "ai.mode";

	public async Task<ServerSettingsDto> GetAsync(CancellationToken ct = default)
	{
		var values = await ValuesAsync(ct);
		return new ServerSettingsDto(
			AllowRegistration: Bool(values, AllowRegistrationKey, config.GetValue("Auth:AllowRegistration", true)),
			GitHubSyncEnabled: IsOn(values, Features.GitHub),
			PeerSyncEnabled: IsOn(values, Features.Peers),
			PluginsEnabled: IsOn(values, Features.Plugins),
			SharingEnabled: IsOn(values, Features.Sharing),
			McpEnabled: IsOn(values, Features.Mcp),
			ClipperEnabled: IsOn(values, Features.Clipper),
			StorageQuotaBytes: Long(values, StorageQuota.DefaultSetting, config.GetValue(StorageQuota.DefaultConfig, 0L)));
	}

	public async Task<ServerSettingsDto> UpdateAsync(ServerSettingsDto settings, CancellationToken ct = default)
	{
		await SetAsync(AllowRegistrationKey, Text(settings.AllowRegistration), ct);
		await SetAsync(Features.GitHub.Key, Text(settings.GitHubSyncEnabled), ct);
		await SetAsync(Features.Peers.Key, Text(settings.PeerSyncEnabled), ct);
		await SetAsync(Features.Plugins.Key, Text(settings.PluginsEnabled), ct);
		await SetAsync(Features.Sharing.Key, Text(settings.SharingEnabled), ct);
		await SetAsync(Features.Mcp.Key, Text(settings.McpEnabled), ct);
		await SetAsync(Features.Clipper.Key, Text(settings.ClipperEnabled), ct);
		await SetAsync(StorageQuota.DefaultSetting, Math.Max(0, settings.StorageQuotaBytes).ToString(CultureInfo.InvariantCulture), ct);
		await db.SaveChangesAsync(ct);
		return await GetAsync(ct);
	}

	// ---------- features ----------

	/// <summary>Every feature by its id, and whether it is on.</summary>
	public async Task<Dictionary<string, bool>> GetFeaturesAsync(CancellationToken ct = default)
	{
		var values = await ValuesAsync(ct);
		return Features.All.ToDictionary(f => f.Id, f => IsOn(values, f));
	}

	public async Task<bool> IsOnAsync(Feature feature, CancellationToken ct = default) => IsOn(await ValuesAsync(ct), feature);

	/// <summary>One at a time, so two admins do not undo each other's choices.</summary>
	public async Task<Dictionary<string, bool>> SetFeatureAsync(string id, bool on, CancellationToken ct = default)
	{
		var feature = Features.All.FirstOrDefault(f => f.Id == id) ?? throw new VaultException(VaultError.NotFound, "There is no such feature.");
		await SetAsync(feature.Key, Text(on), ct);
		if (on && feature == Features.Ai && AiMode(await ValuesAsync(ct)) == AiModes.Off)
		{
			await SetAsync(AiModeKey, AiModes.Personal, ct);
		}

		await db.SaveChangesAsync(ct);
		return await GetFeaturesAsync(ct);
	}

	/// <summary>Who brings the AI key. "Off" when AI is turned off.</summary>
	public async Task<string> GetAiModeAsync(CancellationToken ct = default)
	{
		var values = await ValuesAsync(ct);
		return IsOn(values, Features.Ai) ? AiMode(values) : AiModes.Off;
	}

	/// <summary>Stages the mode; the caller saves. Turning AI off keeps the mode for when it is turned on again.</summary>
	public async Task SetAiModeAsync(string mode, CancellationToken ct = default)
	{
		await SetAsync(Features.Ai.Key, Text(mode != AiModes.Off), ct);
		if (mode != AiModes.Off)
		{
			await SetAsync(AiModeKey, mode, ct);
		}
	}

	private bool IsOn(Dictionary<string, string> values, Feature feature) =>
		Bool(values, feature.Key, config.GetValue(feature.ConfigKey, feature.Default)) && (feature != Features.Ai || AiMode(values) != AiModes.Off);

	private string AiMode(Dictionary<string, string> values)
	{
		var mode = values.GetValueOrDefault(AiModeKey) ?? config["Ai:Mode"]?.ToLowerInvariant();
		return AiModes.All.Contains(mode) ? mode! : AiModes.Personal;
	}

	private Task<Dictionary<string, string>> ValuesAsync(CancellationToken ct) =>
		db.ServerSettings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value, ct);

	public async Task<string?> GetValueAsync(string key, CancellationToken ct = default) =>
		(await db.ServerSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Key == key, ct))?.Value;

	/// <summary>Stages a value; the caller saves.</summary>
	public async Task SetAsync(string key, string value, CancellationToken ct = default)
	{
		var row = await db.ServerSettings.FirstOrDefaultAsync(s => s.Key == key, ct);
		if (row is null)
		{
			db.ServerSettings.Add(new ServerSetting { Key = key, Value = value });
		}
		else
		{
			row.Value = value;
		}
	}

	private static string Text(bool value) => value ? "true" : "false";

	private static bool Bool(Dictionary<string, string> values, string key, bool fallback) =>
		values.TryGetValue(key, out var raw) && bool.TryParse(raw, out var parsed) ? parsed : fallback;

	private static long Long(Dictionary<string, string> values, string key, long fallback) =>
		values.TryGetValue(key, out var raw) && long.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) ? parsed : fallback;
}
