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

	/// <param name="List">The folders between the list folder and the note itself, such as "Inbox".</param>
	public record FoundTask(string Path, string PathKey, string Content, string List);

	/// <summary>A note in a list folder, kept apart from those beside the folders, which are the lists themselves.</summary>
	private sealed record FoundNote(string Path, string PathKey, string Content, string[] Parts);

	/// <returns>One line per task: its title, its list, and what is set for it.</returns>
	public async Task<string> ListAsync(Guid vaultId, bool ofHabits, bool withDone, CancellationToken ct)
	{
		var folder = await FolderAsync(vaultId, ofHabits, ct);
		if (SuggestionService.IsHidden(folder))
		{
			return $"The user keeps {(ofHabits ? "habits" : "tasks")} in a hidden folder, which is not available to apps. New ones can still be suggested.";
		}

		var found = (await NotesInAsync(vaultId, folder, ct))
			.Select(n => (n.Parts, Line: FirstLine(n.Content)))
			.Where(t => withDone || !t.Line.Contains(DoneMark, StringComparison.OrdinalIgnoreCase))
			.ToList();
		var lines = found.Take(MaxListed).Select(t => $"- {t.Parts[^1][..^3]} (in {string.Join('/', t.Parts[..^1])}): {t.Line}");
		return found.Count == 0 ? $"There are no {(ofHabits ? "habits" : "tasks")}."
			: string.Join("\n", lines) + (found.Count > MaxListed ? $"\n({found.Count - MaxListed} more.)" : "");
	}

	/// <summary>The task notes of a vault, for syncing them to a calendar account. Hidden or locked folders are left out.</summary>
	public async Task<List<FoundTask>> TasksAsync(Guid vaultId, CancellationToken ct)
	{
		// A hidden folder (".tasks") is kept from AI apps, not from the person's own sync: it is read here.
		var folder = await FolderAsync(vaultId, ofHabits: false, ct);
		return (await NotesInAsync(vaultId, folder, ct)).Take(MaxListed)
			.Select(n => new FoundTask(n.Path, n.PathKey, n.Content, string.Join('/', n.Parts[..^1]))).ToList();
	}

	/// <summary>The folder a vault keeps its tasks in, such as "Tasks" or a hidden ".tasks".</summary>
	public Task<string> TaskFolderAsync(Guid vaultId, CancellationToken ct) => FolderAsync(vaultId, ofHabits: false, ct);

	private async Task<List<FoundNote>> NotesInAsync(Guid vaultId, string folder, CancellationToken ct)
	{
		var prefix = VaultPath.Key(folder) + "/";
		var notes = db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File && e.PathKey.StartsWith(prefix) && e.PathKey.EndsWith(".md"));
		foreach (var locked in await vaults.LockedPrefixesAsync(vaultId, ct))
		{
			notes = notes.Where(e => !e.PathKey.StartsWith(locked));
		}

		// Path and PathKey have the same length, so the prefix cuts both.
		return (await notes.OrderBy(e => e.PathKey).Select(e => new { e.Path, e.PathKey, e.Content }).ToListAsync(ct))
			.Select(e => new FoundNote(e.Path, e.PathKey, e.Content ?? "", e.Path[prefix.Length..].Split('/')))
			.Where(n => n.Parts.Length > 1 && !n.Parts.Any(p => p.StartsWith('.')))
			.ToList();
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
