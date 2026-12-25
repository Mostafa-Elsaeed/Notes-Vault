using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Ai;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Handwriting;

public record HandwritingFileDto(string Path, int Version);

public record HandwritingPartDto(string? Key, int Page);

/// <param name="Version">The version of the file that the parts were made from.</param>
public record HandwritingSyncRequest(string? Path, int Version, List<HandwritingPartDto>? Parts);

/// <param name="Missing">The keys of the parts that nobody has read yet.</param>
public record HandwritingSyncDto(List<string> Missing);

/// <summary>What is being read right now, so that two devices do not pay for the same page.</summary>
public class HandwritingReads
{
	private readonly ConcurrentDictionary<(Guid, string), byte> _running = [];

	public bool Start(Guid entryId, string key) => _running.TryAdd((entryId, key), 0);

	public void End(Guid entryId, string key) => _running.TryRemove((entryId, key), out _);
}

/// <summary>
/// Keeps the text of handwriting for search. The browser divides a file into parts and draws them, as only it knows how
/// the lines look; each part is read by the AI once.
/// </summary>
public partial class HandwritingService(NotesDbContext db, VaultService vaults, AiService ai)
{
	private const int MaxParts = 2000;
	private const int MaxTextLength = 20_000;

	/// <summary>The files that were read completely, with the version that was read.</summary>
	public async Task<List<HandwritingFileDto>> ListAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		await vaults.GetVaultAsync(userId, vaultId, ct);
		return await db.HandwritingFiles.AsNoTracking()
			.Where(h => h.Entry!.VaultId == vaultId && h.Version > 0)
			.OrderBy(h => h.Entry!.PathKey)
			.Select(h => new HandwritingFileDto(h.Entry!.Path, h.Version))
			.ToListAsync(ct);
	}

	/// <summary>
	/// Says which parts still have to be read. When there are none, the file is up to date, and what is not in it any
	/// more is forgotten. Until then, the old text can still be found.
	/// </summary>
	public async Task<HandwritingSyncDto> SyncAsync(Guid userId, Guid vaultId, HandwritingSyncRequest request, CancellationToken ct)
	{
		var entry = await FindAsync(userId, vaultId, request.Path, ct);
		var parts = request.Parts ?? [];
		if (parts.Count > MaxParts || parts.Any(p => !IsKey(p.Key)))
		{
			throw new VaultException(VaultError.BadRequest, "These are not parts of a file with handwriting.");
		}

		var pages = parts.GroupBy(p => p.Key!).ToDictionary(g => g.Key, g => g.First().Page);
		var file = await db.HandwritingFiles.Include(h => h.Parts).FirstOrDefaultAsync(h => h.EntryId == entry.Id, ct);
		var known = file?.Parts.Select(p => p.Key).ToHashSet() ?? [];
		var missing = pages.Keys.Where(k => !known.Contains(k)).ToList();
		if (missing.Count > 0)
		{
			return new HandwritingSyncDto(missing);
		}

		if (file is null)
		{
			file = new HandwritingFile { EntryId = entry.Id };
			db.HandwritingFiles.Add(file);
		}

		db.HandwritingParts.RemoveRange(file.Parts.Where(p => !pages.ContainsKey(p.Key)));
		foreach (var part in file.Parts.Where(p => pages.ContainsKey(p.Key)))
		{
			part.Page = pages[part.Key];
		}

		file.Version = Math.Clamp(request.Version, 1, entry.Version);
		await SaveAsync(ct);
		return new HandwritingSyncDto([]);
	}

	/// <summary>The file that a part belongs to, after checking that the AI may read it.</summary>
	public async Task<(Guid EntryId, bool Known)> CheckAsync(Guid userId, Guid vaultId, string? path, string? key, CancellationToken ct)
	{
		var entry = await FindAsync(userId, vaultId, path, ct);
		if (!await ai.ReadsHandwritingAsync(userId, ct))
		{
			throw new VaultException(VaultError.BadRequest, "Reading handwriting is turned off in Settings → AI.");
		}

		if (!IsKey(key))
		{
			throw new VaultException(VaultError.BadRequest, "This is not a part of a file with handwriting.");
		}

		return (entry.Id, await db.HandwritingParts.AnyAsync(p => p.EntryId == entry.Id && p.Key == key, ct));
	}

	/// <param name="answer">Null when the AI cannot read this part. It is not asked again.</param>
	public async Task KeepAsync(Guid entryId, string key, int page, string? answer, CancellationToken ct)
	{
		// The file may have been deleted, or encrypted, while the AI was reading.
		var content = await db.Entries.AsNoTracking().Where(e => e.Id == entryId).Select(e => e.Content).FirstOrDefaultAsync(ct);
		if (content is null || LockedFolder.IsEncrypted(content))
		{
			return;
		}

		if (!await db.HandwritingFiles.AnyAsync(h => h.EntryId == entryId, ct))
		{
			db.HandwritingFiles.Add(new HandwritingFile { EntryId = entryId });
		}

		var text = Spaces().Replace(answer ?? "", " ").Trim();
		text = text is "NONE" or "NONE." ? "" : text.Length <= MaxTextLength ? text : text[..MaxTextLength];
		db.HandwritingParts.Add(new HandwritingPart { EntryId = entryId, Key = key, Page = page, Text = text });
		await SaveAsync(ct);
	}

	private async Task<VaultEntry> FindAsync(Guid userId, Guid vaultId, string? path, CancellationToken ct)
	{
		var entry = await vaults.GetFileAsync(userId, vaultId, path, ct);
		if (!HandwritingFiles.Is(entry.Path) || entry.Content is null)
		{
			throw new VaultException(VaultError.BadRequest, $"'{entry.Path}' is not a file with handwriting.");
		}

		await vaults.EnsureNotLockedAsync(vaultId, entry.Path, ct);
		return entry;
	}

	private async Task SaveAsync(CancellationToken ct)
	{
		try
		{
			await db.SaveChangesAsync(ct);
		}
		catch (DbUpdateException)
		{
			throw new VaultException(VaultError.Conflict, "The file was changed at the same time.");
		}
	}

	private static bool IsKey(string? key) => key is { Length: > 0 and <= 64 } && key.All(char.IsAsciiLetterOrDigit);

	[GeneratedRegex(@"\s+")]
	private static partial Regex Spaces();
}
