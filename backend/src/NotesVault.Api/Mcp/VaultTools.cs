using System.ComponentModel;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using ModelContextProtocol;
using ModelContextProtocol.Server;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Mcp;

/// <summary>What an AI app can do with the vault its key opens. Nothing here changes a note.</summary>
[McpServerToolType]
public class VaultTools(VaultService vaults, SuggestionService suggestions)
{
	private const int PageLength = 40_000;
	private const int MaxListed = 1000;
	private const int MaxHits = 50;

	private const string PathHelp = "Path of the note in the vault, for example \"Projects/Trip.md\".";
	private const string ReasonHelp = "One sentence that tells the user why, shown with the suggestion.";

	[McpServerTool(Name = "search_notes", Title = "Search notes", ReadOnly = true, OpenWorld = false)]
	[Description("Finds notes whose name or text contains the given text (case-insensitive, matched as one phrase, so prefer a single word or a short phrase). Returns paths with a snippet.")]
	public Task<string> SearchAsync(ClaimsPrincipal user, [Description("The text to look for.")] string query, CancellationToken ct) => RunAsync(async () =>
	{
		var hits = (await vaults.SearchAsync(UserId(user), VaultId(user), query, ct)).Where(h => !SuggestionService.IsHidden(h.Path)).ToList();
		if (hits.Count == 0)
		{
			return "No notes found.";
		}

		var result = string.Join("\n", hits.Take(MaxHits).Select(h => string.IsNullOrWhiteSpace(h.Snippet) ? $"- {h.Path}"
			: $"- {h.Path}{(h.Handwriting ? h.Page is null ? " (handwriting)" : $" (handwriting, page {h.Page})" : "")}: {h.Snippet}"));
		return hits.Count > MaxHits ? $"{result}\n(More notes match. Use a more specific text.)" : result;
	});

	[McpServerTool(Name = "list_notes", Title = "List notes", ReadOnly = true, OpenWorld = false)]
	[Description("Lists the paths of the notes and attachments in the vault, or in one folder and its subfolders.")]
	public Task<string> ListAsync(ClaimsPrincipal user, [Description("Only this folder, for example \"Projects\". Leave out for the whole vault.")] string? folder = null,
		CancellationToken ct = default) => RunAsync(async () =>
	{
		var prefix = string.IsNullOrWhiteSpace(folder?.Trim('/')) ? "" : VaultPath.Key(VaultPath.Normalize(folder)) + "/";
		var entries = await vaults.ListEntriesAsync(UserId(user), VaultId(user), ct);
		var locked = await vaults.LockedPrefixesAsync(VaultId(user), ct);
		var files = entries
			.Where(e => !locked.Any(l => VaultPath.Key(e.Path).StartsWith(l, StringComparison.Ordinal))
				&& e.Kind == "file" && !SuggestionService.IsHidden(e.Path) && VaultPath.Key(e.Path).StartsWith(prefix, StringComparison.Ordinal))
			.ToList();
		if (files.Count == 0)
		{
			return "There are no notes here.";
		}

		var result = string.Join("\n", files.Take(MaxListed).Select(e => e.Path));
		return files.Count > MaxListed ? $"{result}\n({files.Count - MaxListed} more. List a folder, or search.)" : result;
	});

	[McpServerTool(Name = "read_note", Title = "Read a note", ReadOnly = true, OpenWorld = false)]
	[Description("Returns the Markdown text of a note. Long notes come in parts; the end of a part says how to get the next one.")]
	public Task<string> ReadAsync(ClaimsPrincipal user, [Description(PathHelp)] string path,
		[Description("Where to start, in characters. Leave out to start at the beginning.")] int offset = 0, CancellationToken ct = default) => RunAsync(async () =>
	{
		path = SuggestionService.NotePath(path);
		await vaults.EnsureNotLockedAsync(VaultId(user), path, ct);
		var text = (await vaults.ReadTextAsync(UserId(user), VaultId(user), path, ct)).Content;
		offset = Math.Clamp(offset, 0, text.Length);
		var end = Math.Min(text.Length, offset + PageLength);
		if (offset == 0 && end == text.Length)
		{
			return text.Length == 0 ? "(The note is empty.)" : text;
		}

		var part = new StringBuilder(text, offset, end - offset, PageLength + 200);
		part.Append($"\n\n[Characters {offset} to {end} of {text.Length}.");
		return part.Append(end < text.Length ? $" Continue with offset {end}.]" : " This is the end.]").ToString();
	});

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_edit", Title = "Suggest an edit", Destructive = false, OpenWorld = false)]
	[Description("Suggests replacing a piece of a note with new text. The note does not change until the user accepts the suggestion in Notes Vault, so do not say that it has changed. Read the note first. Use one call for each place to change.")]
	public Task<string> SuggestEditAsync(ClaimsPrincipal user, [Description(PathHelp)] string path,
		[Description("The exact text to replace, copied from the note. It must occur exactly once.")] string old_text,
		[Description("The text to put there. Empty to remove the old text.")] string new_text,
		[Description(ReasonHelp)] string? reason = null, CancellationToken ct = default) =>
		SuggestAsync(user, path, isNew: false, old_text, new_text, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_addition", Title = "Suggest an addition", Destructive = false, OpenWorld = false)]
	[Description("Suggests adding text to the end of a note. The note does not change until the user accepts the suggestion in Notes Vault.")]
	public Task<string> SuggestAdditionAsync(ClaimsPrincipal user, [Description(PathHelp)] string path,
		[Description("The Markdown text to add.")] string text, [Description(ReasonHelp)] string? reason = null, CancellationToken ct = default) =>
		SuggestAsync(user, path, isNew: false, null, text, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_note", Title = "Suggest a new note", Destructive = false, OpenWorld = false)]
	[Description("Suggests a new note. It is not created until the user accepts the suggestion in Notes Vault. Link to other notes with [[Note name]].")]
	public Task<string> SuggestNoteAsync(ClaimsPrincipal user, [Description(PathHelp + " Missing folders are created.")] string path,
		[Description("The Markdown text of the note.")] string content, [Description(ReasonHelp)] string? reason = null, CancellationToken ct = default) =>
		SuggestAsync(user, path, isNew: true, null, content, reason, ct);

	private Task<string> SuggestAsync(ClaimsPrincipal user, string path, bool isNew, string? oldText, string newText, string? reason,
		CancellationToken ct) => RunAsync(async () =>
	{
		var saved = await suggestions.SuggestAsync(UserId(user), VaultId(user), Guid.Parse(user.FindFirstValue(McpKeyHandler.KeyClaim)!),
			path, isNew, oldText, newText, reason, ct);
		return $"Suggested for {saved}. It waits for the user to accept or reject it in Notes Vault.";
	});

	private static Guid UserId(ClaimsPrincipal user) => VaultEndpoints.UserId(user);

	private static Guid VaultId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(McpKeyHandler.VaultClaim)!);

	/// <summary>Only messages of an McpException reach the app.</summary>
	private static async Task<string> RunAsync(Func<Task<string>> action)
	{
		try
		{
			return await action();
		}
		catch (VaultException e)
		{
			throw new McpException(e.Message);
		}
	}
}
