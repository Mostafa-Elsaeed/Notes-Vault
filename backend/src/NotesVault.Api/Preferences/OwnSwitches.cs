using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Preferences;

/// <summary>What users have turned off for themselves in their settings. The app hides it; here it is for what the server does by itself.</summary>
public static class OwnSwitches
{
	/// <summary>The name of the preference with the list, as the app writes it.</summary>
	public const string Name = "turnedOff";

	public static async Task<HashSet<Guid>> WhoTurnedOffAsync(this NotesDbContext db, Feature feature, CancellationToken ct)
	{
		var lists = await db.UserPreferences.AsNoTracking().Where(p => p.Name == Name && p.Value.Contains(feature.Id)).ToListAsync(ct);
		return lists.Where(p => Has(p.Value, feature.Id)).Select(p => p.UserId).ToHashSet();
	}

	/// <summary>The app decides what it writes, so it can be anything.</summary>
	private static bool Has(string json, string id)
	{
		using var value = JsonDocument.Parse(json);
		return value.RootElement.ValueKind == JsonValueKind.Array
			&& value.RootElement.EnumerateArray().Any(e => e.ValueKind == JsonValueKind.String && e.ValueEquals(id));
	}
}
