using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Mcp;

public record SuggestionDto(Guid Id, string Path, bool IsNew, string? Reason, string App, long CreatedAt);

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

		if (await db.EditSuggestions.CountAsync(s => s.VaultId == vaultId, ct) >= MaxPending)
		{
			throw new VaultException(VaultError.BadRequest,
				"Too many suggestions are waiting. Ask the user to review them in Notes Vault first.");
		}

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

		reason = reason?.Trim();
		db.EditSuggestions.Add(new EditSuggestion
		{
			Id = Guid.NewGuid(),
			VaultId = vaultId,
			EntryId = entryId,
			Path = path,
			OldText = oldText,
			NewText = newText,
			Reason = string.IsNullOrEmpty(reason) ? null : reason[..Math.Min(reason.Length, MaxReasonLength)],
			App = await db.McpKeys.Where(k => k.Id == keyId).Select(k => k.Name).FirstAsync(ct),
			CreatedAt = time.GetUtcNow().UtcDateTime,
		});
		await db.SaveChangesAsync(ct);
		return path;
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
			.Select(s => new { s.Id, Path = s.Entry != null ? s.Entry.Path : s.Path, IsNew = s.EntryId == null, s.Reason, s.App, s.CreatedAt })
			.ToListAsync(ct);
		return rows.Select(s => new SuggestionDto(s.Id, s.Path, s.IsNew, s.Reason, s.App, McpKeyService.Ms(s.CreatedAt))).ToList();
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
