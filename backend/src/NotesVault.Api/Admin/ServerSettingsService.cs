using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Admin;

/// <summary>Server-wide settings. Environment variables give the defaults; the admin panel can override them.</summary>
public record ServerSettingsDto(bool AllowRegistration, bool GitHubSyncEnabled = true, bool PeerSyncEnabled = true, bool PluginsEnabled = true,
	bool SharingEnabled = true, bool McpEnabled = true, bool ClipperEnabled = true);

public class ServerSettingsService(NotesDbContext db, IConfiguration config)
{
	private const string AllowRegistrationKey = "auth.allowRegistration";
	private const string GitHubSyncKey = "github.enabled";
	private const string PeerSyncKey = "peers.enabled";
	private const string PluginsKey = "plugins.enabled";
	private const string SharingKey = "sharing.enabled";
	private const string McpKey = "mcp.enabled";
	private const string ClipperKey = "clipper.enabled";

	public async Task<ServerSettingsDto> GetAsync(CancellationToken ct = default)
	{
		var values = await db.ServerSettings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value, ct);
		return new ServerSettingsDto(
			AllowRegistration: Bool(values, AllowRegistrationKey, config.GetValue("Auth:AllowRegistration", true)),
			GitHubSyncEnabled: Bool(values, GitHubSyncKey, config.GetValue("GitHub:Enabled", true)),
			PeerSyncEnabled: Bool(values, PeerSyncKey, config.GetValue("Peers:Enabled", true)),
			PluginsEnabled: Bool(values, PluginsKey, config.GetValue("Plugins:Enabled", true)),
			SharingEnabled: Bool(values, SharingKey, config.GetValue("Sharing:Enabled", true)),
			McpEnabled: Bool(values, McpKey, config.GetValue("Mcp:Enabled", true)),
			ClipperEnabled: Bool(values, ClipperKey, config.GetValue("Clipper:Enabled", true)));
	}

	public async Task<ServerSettingsDto> UpdateAsync(ServerSettingsDto settings, CancellationToken ct = default)
	{
		await SetAsync(AllowRegistrationKey, settings.AllowRegistration ? "true" : "false", ct);
		await SetAsync(GitHubSyncKey, settings.GitHubSyncEnabled ? "true" : "false", ct);
		await SetAsync(PeerSyncKey, settings.PeerSyncEnabled ? "true" : "false", ct);
		await SetAsync(PluginsKey, settings.PluginsEnabled ? "true" : "false", ct);
		await SetAsync(SharingKey, settings.SharingEnabled ? "true" : "false", ct);
		await SetAsync(McpKey, settings.McpEnabled ? "true" : "false", ct);
		await SetAsync(ClipperKey, settings.ClipperEnabled ? "true" : "false", ct);
		await db.SaveChangesAsync(ct);
		return await GetAsync(ct);
	}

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

	private static bool Bool(Dictionary<string, string> values, string key, bool fallback) =>
		values.TryGetValue(key, out var raw) && bool.TryParse(raw, out var parsed) ? parsed : fallback;
}
