using System.Reflection;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>What this server is for linked servers: its id and name, and whether it syncs at all.</summary>
public class PeerIdentity(NotesDbContext db, ServerSettingsService settings)
{
	/// <summary>The admin's "Server sync" switch. When off, nothing syncs and linked servers are turned away; links and keys stay.</summary>
	public async Task<bool> EnabledAsync(CancellationToken ct) => (await settings.GetAsync(ct)).PeerSyncEnabled;

	public static IResult TurnedOff() => Results.Problem(
		"Server sync is turned off on this server. An admin can turn it back on under Linked servers.",
		statusCode: StatusCodes.Status503ServiceUnavailable);

	public async Task<PeerHello> HelloAsync(CancellationToken ct)
	{
		var id = await settings.GetValueAsync("server.id", ct);
		if (!Guid.TryParse(id, out var serverId))
		{
			serverId = Guid.NewGuid();
			await settings.SetAsync("server.id", serverId.ToString(), ct);
			await db.SaveChangesAsync(ct);
		}

		var name = await settings.GetValueAsync("server.name", ct) ?? "Quanta";
		var version = typeof(PeerIdentity).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
		return new PeerHello(serverId, name, version);
	}

	public async Task RenameAsync(string? name, CancellationToken ct)
	{
		await settings.SetAsync("server.name", CleanName(name, "Quanta"), ct);
		await db.SaveChangesAsync(ct);
	}

	public static string CleanName(string? name, string fallback)
	{
		var clean = name?.Trim();
		if (string.IsNullOrEmpty(clean))
		{
			return fallback;
		}

		return clean.Length > 100 ? clean[..100] : clean;
	}
}
