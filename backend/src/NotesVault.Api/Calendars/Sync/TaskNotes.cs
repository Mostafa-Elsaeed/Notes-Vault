using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Sync;

/// <summary>
/// Makes, changes and removes task notes for tasks that come from Google, in the same shape the app writes them:
/// the title is the file name, the first line holds the fields, and the note is shown in its list's file.
/// </summary>
public partial class TaskNotes(NotesDbContext db, VaultService vaults)
{
	private const int LongestName = 100;

	/// <returns>The key of the new note, to link it to its Google task.</returns>
	public async Task<string> CreateAsync(Guid userId, Guid vaultId, string folder, string list, GoogleTaskRow task, CancellationToken ct)
	{
		var path = await FreePathAsync(vaultId, folder, list, NameFor(task.Title), ct);
		await vaults.WriteTextAsync(userId, vaultId, path, FieldLine(task.Done, task.Due!.Value, list), null, ct);
		await ShowInListAsync(userId, vaultId, folder, list, path, task.Done, add: true, ct);
		return VaultPath.Key(path);
	}

	/// <summary>Writes the day and the done mark of a note back, keeping the list it is in. The title (file name) is left as it is.</summary>
	public async Task ChangeAsync(Guid userId, Guid vaultId, string path, GoogleTaskRow task, CancellationToken ct)
	{
		var entry = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.VaultId == vaultId && e.PathKey == VaultPath.Key(path), ct);
		if (entry is null)
		{
			return;
		}

		var list = ListField().Match(entry.Content ?? "") is { Success: true } m ? m.Groups[1].Value.Trim('"') : "Inbox";
		await vaults.WriteTextAsync(userId, vaultId, entry.Path, WithFieldLine(entry.Content ?? "", FieldLine(task.Done, task.Due!.Value, list)), null, ct, keepRevision: true);
		var folder = entry.Path[..entry.Path.IndexOf('/')];
		await ShowInListAsync(userId, vaultId, folder, list, entry.Path, task.Done, add: true, ct);
	}

	/// <summary>Removes the note and the line that shows it. The note is kept as a deleted file, so it can be brought back.</summary>
	public async Task DeleteAsync(Guid userId, Guid vaultId, string path, string folder, string list, CancellationToken ct)
	{
		var entry = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.VaultId == vaultId && e.PathKey == VaultPath.Key(path), ct);
		if (entry is not null)
		{
			await vaults.DeleteAsync(userId, vaultId, entry.Path, ct);
			await ShowInListAsync(userId, vaultId, folder, list, entry.Path, false, add: false, ct);
		}
	}

	private async Task<string> FreePathAsync(Guid vaultId, string folder, string list, string name, CancellationToken ct)
	{
		var taken = await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.PathKey.StartsWith(VaultPath.Key($"{folder}/{list}") + "/"))
			.Select(e => e.PathKey).ToListAsync(ct);
		var set = taken.ToHashSet();
		for (var n = 1; ; n++)
		{
			var path = $"{folder}/{list}/{name}{(n == 1 ? "" : $" {n}")}.md";
			if (!set.Contains(VaultPath.Key(path)))
			{
				return path;
			}
		}
	}

	/// <summary>Adds or removes the note's line in the file of its list, which is made when it is not there yet.</summary>
	private async Task ShowInListAsync(Guid userId, Guid vaultId, string folder, string list, string notePath, bool done, bool add, CancellationToken ct)
	{
		var listPath = $"{folder}/{list}.md";
		var entry = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.VaultId == vaultId && e.PathKey == VaultPath.Key(listPath), ct);
		var target = VaultPath.Key(notePath.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? notePath[..^3] : notePath);
		var lines = (entry?.Content ?? "").ReplaceLineEndings("\n").Split('\n').ToList();
		var at = lines.FindIndex(l => LinkIn().Match(l) is { Success: true } m && VaultPath.Key(m.Groups[1].Value.Trim()) == target);
		var wanted = $"- [{(done ? "x" : " ")}] [[{notePath[..^3]}|{Stem(notePath)}]]";
		if (add)
		{
			if (at >= 0)
			{
				lines[at] = wanted;
			}
			else
			{
				lines.Add(wanted);
			}
		}
		else if (at >= 0)
		{
			lines.RemoveAt(at);
		}
		else
		{
			return;
		}

		var text = string.Join('\n', lines).Trim('\n');
		if (text.Length == 0 && entry is null)
		{
			return;
		}

		await vaults.WriteTextAsync(userId, vaultId, listPath, text.Length == 0 ? "" : text + "\n", null, ct);
	}

	/// <summary>Puts a new first line in place of the old one, keeping any frontmatter and the text below.</summary>
	private static string WithFieldLine(string content, string fieldLine)
	{
		var lines = content.ReplaceLineEndings("\n").Split('\n').ToList();
		var start = lines.Count > 0 && lines[0].TrimEnd() == "---"
			? lines.FindIndex(1, l => l.TrimEnd() == "---") + 1
			: 0;
		while (start < lines.Count && lines[start].Trim().Length == 0)
		{
			start++;
		}

		if (start < lines.Count)
		{
			lines[start] = fieldLine;
		}
		else
		{
			lines.Add(fieldLine);
		}

		return string.Join('\n', lines);
	}

	/// <summary>The fields of a dated task, in the order the app writes them.</summary>
	private static string FieldLine(bool done, DateOnly due, string list) =>
		$"%Status:{(done ? "Done" : "Todo")}, @Date:{due:dd/MM/yyyy}, ~List:{WriteName(list)}";

	/// <summary>A name with quotes when it is more than letters, numbers, "_" or "-", as the app writes a list.</summary>
	private static string WriteName(string name) => PlainName().IsMatch(name) ? name : $"\"{name}\"";

	/// <summary>A file name from a title, without what a file cannot hold, like the app's nameFor.</summary>
	private static string NameFor(string title)
	{
		var name = SlashLike().Replace(title, " - ");
		name = Drop().Replace(name, "");
		name = Spaces().Replace(name, " ");
		name = Trim().Replace(name, "");
		if (name.Length == 0)
		{
			return "Task";
		}

		if (name.Length <= LongestName)
		{
			return name;
		}

		var cut = name[..LongestName];
		var space = cut.LastIndexOf(' ');
		return (space > 0 ? cut[..space] : cut).Trim();
	}

	private static string Stem(string path)
	{
		var name = path[(path.LastIndexOf('/') + 1)..];
		return name.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? name[..^3] : name;
	}

	[GeneratedRegex(@"(?<![^\s,(])[~](?:List):\s?(""[^""\n]+""|[\p{L}\p{N}_-]+)")]
	private static partial Regex ListField();

	[GeneratedRegex(@"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]")]
	private static partial Regex LinkIn();

	[GeneratedRegex(@"^[\p{L}\p{N}_-]+$")]
	private static partial Regex PlainName();

	[GeneratedRegex(@"[/\\|:]+")]
	private static partial Regex SlashLike();

	[GeneratedRegex(@"[*""<>?\[\]#^]")]
	private static partial Regex Drop();

	[GeneratedRegex(@"\s+")]
	private static partial Regex Spaces();

	[GeneratedRegex(@"^[\s.-]+|[\s.-]+$")]
	private static partial Regex Trim();
}
