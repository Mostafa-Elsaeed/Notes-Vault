using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Mcp;

/// <summary>Finds the tasks and habits of a vault for AI apps. Each is a note in a folder of its list; what its first line says is for the app to read.</summary>
public class TaskReader(NotesDbContext db, VaultService vaults)
{
	public const int MaxListed = 300;

	/// <summary>The browser keeps the chosen folders here: see lib/tasks/settings.ts.</summary>
	private const string Settings = ".obsidian/quanta-lists.json";
	private const string DoneMark = "%Status:Done";

	/// <returns>One line per task: its title, its list, and what is set for it.</returns>
	public async Task<string> ListAsync(Guid vaultId, bool ofHabits, bool withDone, CancellationToken ct)
	{
		var folder = await FolderAsync(vaultId, ofHabits, ct);
		if (SuggestionService.IsHidden(folder))
		{
			return $"The user keeps {(ofHabits ? "habits" : "tasks")} in a hidden folder, which is not available to apps. New ones can still be suggested.";
		}

		var prefix = VaultPath.Key(folder) + "/";
		var notes = db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File && e.PathKey.StartsWith(prefix) && e.PathKey.EndsWith(".md"));
		foreach (var locked in await vaults.LockedPrefixesAsync(vaultId, ct))
		{
			notes = notes.Where(e => !e.PathKey.StartsWith(locked));
		}

		var found = (await notes.OrderBy(e => e.PathKey).Select(e => new { e.Path, e.Content }).ToListAsync(ct))
			.Select(e => (Parts: e.Path[prefix.Length..].Split('/'), Line: FirstLine(e.Content ?? "")))
			// The notes beside the folders are the lists themselves.
			.Where(t => t.Parts.Length > 1 && !t.Parts.Any(p => p.StartsWith('.')) && (withDone || !t.Line.Contains(DoneMark, StringComparison.OrdinalIgnoreCase)))
			.ToList();
		var lines = found.Take(MaxListed).Select(t => $"- {t.Parts[^1][..^3]} (in {string.Join('/', t.Parts[..^1])}): {t.Line}");
		return found.Count == 0 ? $"There are no {(ofHabits ? "habits" : "tasks")}."
			: string.Join("\n", lines) + (found.Count > MaxListed ? $"\n({found.Count - MaxListed} more.)" : "");
	}

	private async Task<string> FolderAsync(Guid vaultId, bool ofHabits, CancellationToken ct)
	{
		var usual = ofHabits ? "Habits" : "Tasks";
		var text = await db.Entries.AsNoTracking().Where(e => e.VaultId == vaultId && e.PathKey == Settings).Select(e => e.Content).FirstOrDefaultAsync(ct);
		try
		{
			using var json = JsonDocument.Parse(text ?? "{}");
			return json.RootElement.ValueKind == JsonValueKind.Object && json.RootElement.TryGetProperty(ofHabits ? "habits" : "folder", out var folder)
				&& folder.ValueKind == JsonValueKind.String && folder.GetString()!.Trim().Trim('/') is { Length: > 0 } chosen ? chosen : usual;
		}
		catch (JsonException)
		{
			return usual;
		}
	}

	/// <summary>Below the properties.</summary>
	private static string FirstLine(string text)
	{
		var lines = text.ReplaceLineEndings("\n").Split('\n');
		var end = lines[0].TrimEnd() == "---" ? Array.FindIndex(lines, 1, l => l.TrimEnd() == "---") : -1;
		return lines.Skip(end + 1).FirstOrDefault(l => !string.IsNullOrWhiteSpace(l))?.Trim() ?? "";
	}
}
