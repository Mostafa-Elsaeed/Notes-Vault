using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Mcp;

/// <param name="Action">What the browser does when it is accepted, as JSON; null for a change of a note.</param>
public record SuggestionDto(Guid Id, string Path, bool IsNew, string? Reason, string App, long CreatedAt, string? Action = null);

/// <param name="Version">The note's version this review is based on; accepting only works while it is still current.</param>
/// <param name="Problem">Why the suggestion can no longer be used; null when it can.</param>
public record SuggestionReviewDto(Guid Id, string Path, string Before, string? After, int Version, string? Problem);

public record AcceptSuggestionRequest(int Version);

/// <summary>Changes that AI apps ask for. They wait here, and only the user's own accept writes them to the vault.</summary>
public class SuggestionService(NotesDbContext db, VaultService vaults, TimeProvider time)
{
	public const int MaxPending = 100;
	public const int MaxTextLength = 1_000_000;
	public const int MaxReasonLength = 500;
	public const int MaxTitleLength = 300;
	public const int MaxActionLength = 100_000;

	/// <summary>Arabic and other letters stay as they are. It is only ever read as JSON, and never put into a page.</summary>
	private static readonly JsonSerializerOptions ReadableJson = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

	// ---------- for AI apps ----------

	/// <summary>
	/// Files a suggestion. <paramref name="oldText"/> null means: a new note, or an addition to the end of an existing one.
	/// </summary>
	public async Task<string> SuggestAsync(Guid userId, Guid vaultId, Guid keyId, string? rawPath, bool isNew, string? oldText,
		string newText, string? reason, CancellationToken ct)
	{
		var path = NotePath(rawPath);
		await vaults.EnsureNotLockedAsync(vaultId, path, ct);
		if (newText.Length > MaxTextLength || oldText?.Length > MaxTextLength)
		{
			throw new VaultException(VaultError.BadRequest, $"The text is longer than {MaxTextLength:N0} characters.");
		}

		await EnsureRoomAsync(vaultId, ct);
		Guid? entryId = null;
		if (isNew)
		{
			if (await db.Entries.AnyAsync(e => e.VaultId == vaultId && e.PathKey == VaultPath.Key(path), ct))
			{
				throw new VaultException(VaultError.Conflict, $"'{path}' already exists. Suggest an edit to it instead.");
			}
		}
		else
		{
			var current = await vaults.ReadTextAsync(userId, vaultId, path, ct);
			// Checked now, so the app can correct itself; checked again when the user reviews it.
			Apply(current.Content, oldText, newText);
			path = current.Path;
			entryId = await db.Entries.Where(e => e.VaultId == vaultId && e.PathKey == VaultPath.Key(path)).Select(e => e.Id).FirstAsync(ct);
		}

		await AddAsync(new EditSuggestion { Path = path, VaultId = vaultId, EntryId = entryId, OldText = oldText, NewText = newText, App = "" }, keyId, reason, ct);
		return path;
	}

	/// <summary>Files something that is not a text of a note, such as a new task. Only the browser knows tasks, so it checks and does it.</summary>
	/// <param name="title">What it is about, for the list of suggestions.</param>
	public async Task SuggestActionAsync(Guid vaultId, Guid keyId, string title, JsonObject action, string? reason, CancellationToken ct)
	{
		title = title.ReplaceLineEndings(" ").Trim();
		var json = action.ToJsonString(ReadableJson);
		if (title.Length is 0 or > MaxTitleLength || json.Length > MaxActionLength)
		{
			throw new VaultException(VaultError.BadRequest, $"Give a title of up to {MaxTitleLength} characters, and at most {MaxActionLength:N0} characters in all.");
		}

		await EnsureRoomAsync(vaultId, ct);
		await AddAsync(new EditSuggestion { Path = title, VaultId = vaultId, NewText = "", Action = json, App = "" }, keyId, reason, ct);
	}

	private async Task EnsureRoomAsync(Guid vaultId, CancellationToken ct)
	{
		if (await db.EditSuggestions.CountAsync(s => s.VaultId == vaultId, ct) >= MaxPending)
		{
			throw new VaultException(VaultError.BadRequest,
				"Too many suggestions are waiting. Ask the user to review them in Quanta first.");
		}
	}

	private async Task AddAsync(EditSuggestion suggestion, Guid keyId, string? reason, CancellationToken ct)
	{
		reason = reason?.Trim();
		suggestion.Id = Guid.NewGuid();
		suggestion.Reason = string.IsNullOrEmpty(reason) ? null : reason[..Math.Min(reason.Length, MaxReasonLength)];
		suggestion.App = await db.McpKeys.Where(k => k.Id == keyId).Select(k => k.Name).FirstAsync(ct);
		suggestion.CreatedAt = time.GetUtcNow().UtcDateTime;
		db.EditSuggestions.Add(suggestion);
		await db.SaveChangesAsync(ct);
	}

	/// <summary>AI apps only see notes: hidden folders hold plugin code and settings.</summary>
	public static bool IsHidden(string path) => path.Split('/').Any(s => s.StartsWith('.'));

	public static string NotePath(string? rawPath)
	{
		var path = VaultPath.Normalize(rawPath);
		return !IsHidden(path) && path.EndsWith(".md", StringComparison.OrdinalIgnoreCase)
			? path
			: throw new VaultException(VaultError.BadRequest, $"'{path}' is not a note. Paths of notes end in .md, and hidden folders are not available.");
	}

	// ---------- for the user ----------

	public async Task<List<SuggestionDto>> ListAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		var rows = await Mine(userId, vaultId).AsNoTracking()
			.OrderBy(s => s.CreatedAt)
			.Select(s => new { s.Id, Path = s.Entry != null ? s.Entry.Path : s.Path, IsNew = s.EntryId == null, s.Reason, s.App, s.CreatedAt, s.Action })
			.ToListAsync(ct);
		return rows.Select(s => new SuggestionDto(s.Id, s.Path, s.IsNew, s.Reason, s.App, McpKeyService.Ms(s.CreatedAt), s.Action)).ToList();
	}

	public async Task<SuggestionReviewDto> ReviewAsync(Guid userId, Guid vaultId, Guid id, CancellationToken ct) =>
		Review(await FindAsync(userId, vaultId, id, ct));

	public async Task<FileContentDto> AcceptAsync(Guid userId, Guid vaultId, Guid id, int version, CancellationToken ct)
	{
		var suggestion = await FindAsync(userId, vaultId, id, ct);
		var review = Review(suggestion);
		if (review.Problem is not null)
		{
			throw new VaultException(VaultError.Conflict, review.Problem);
		}

		// Saved together with the note, so a suggestion can neither be lost nor be used twice.
		db.EditSuggestions.Remove(suggestion);
		var file = await vaults.WriteTextAsync(userId, vaultId, review.Path, review.After, version, ct, keepRevision: true);
		await db.SaveChangesAsync(ct); // only has something to do when the note already had this text
		return file;
	}

	public async Task RejectAsync(Guid userId, Guid vaultId, Guid id, CancellationToken ct)
	{
		if (await Mine(userId, vaultId).Where(s => s.Id == id).ExecuteDeleteAsync(ct) == 0)
		{
			throw NotFound();
		}
	}

	private IQueryable<EditSuggestion> Mine(Guid userId, Guid vaultId) =>
		db.EditSuggestions.Where(s => s.VaultId == vaultId && s.Vault!.OwnerId == userId);

	private async Task<EditSuggestion> FindAsync(Guid userId, Guid vaultId, Guid id, CancellationToken ct) =>
		await Mine(userId, vaultId).Include(s => s.Entry).FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw NotFound();

	private static VaultException NotFound() => new(VaultError.NotFound, "This suggestion no longer exists.");

	private static SuggestionReviewDto Review(EditSuggestion s)
	{
		if (s.Action is not null)
		{
			return new SuggestionReviewDto(s.Id, s.Path, "", null, 0, "This is done by the app itself. Update Quanta on this device.");
		}

		if (s.Entry is null)
		{
			return new SuggestionReviewDto(s.Id, s.Path, "", s.NewText, 0, null);
		}

		var before = s.Entry.Content ?? "";
		try
		{
			return new SuggestionReviewDto(s.Id, s.Entry.Path, before, Apply(before, s.OldText, s.NewText), s.Entry.Version, null);
		}
		catch (VaultException)
		{
			return new SuggestionReviewDto(s.Id, s.Entry.Path, before, null, s.Entry.Version,
				"The note has changed since, and the text to replace is no longer there.");
		}
	}

	/// <summary>The note with the change made, or an error when it is not clear where the change goes.</summary>
	public static string Apply(string note, string? oldText, string newText)
	{
		var newline = note.Contains("\r\n") ? "\r\n" : "\n";
		newText = newText.ReplaceLineEndings(newline);
		if (oldText is null)
		{
			var gap = note.Length == 0 || note.EndsWith(newline + newline, StringComparison.Ordinal) ? ""
				: note.EndsWith('\n') ? newline : newline + newline;
			return note + gap + newText;
		}

		oldText = oldText.ReplaceLineEndings(newline);
		var at = oldText.Length == 0 ? -1 : note.IndexOf(oldText, StringComparison.Ordinal);
		if (at < 0)
		{
			throw new VaultException(VaultError.BadRequest, "The text to replace is not in the note. Read the note again and copy it exactly.");
		}

		if (note.IndexOf(oldText, at + 1, StringComparison.Ordinal) >= 0)
		{
			throw new VaultException(VaultError.BadRequest, "The text to replace is in the note more than once. Include more of the text around it.");
		}

		return note[..at] + newText + note[(at + oldText.Length)..];
	}
}
