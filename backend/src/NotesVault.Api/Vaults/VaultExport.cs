using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Vaults;

/// <summary>
/// Writes vaults as one zip file, each in a folder with its name. Files are read and sent one after the other, so a large
/// vault needs little memory, and web proxies see that something is coming. Locked folders are in it as they are stored: encrypted.
/// </summary>
public class VaultExport(NotesDbContext db, VaultService vaults)
{
	/// <summary>What is compressed already only costs time.</summary>
	private static readonly HashSet<string> Compressed = new(StringComparer.OrdinalIgnoreCase)
	{
		".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".mp3", ".m4a", ".ogg", ".opus", ".webm", ".mp4", ".mov", ".zip", ".docx", ".xlsx", ".pptx", ".epub", ".woff2",
	};

	/// <summary>Says to an import that each folder at the top is a vault: see lib/import/plan.ts.</summary>
	public const string Comment = "Quanta vaults";

	/// <param name="vaultIds">Only these; none for all of the user.</param>
	public async Task<List<VaultDto>> ChooseAsync(Guid userId, Guid[] vaultIds, CancellationToken ct)
	{
		foreach (var id in vaultIds)
		{
			await vaults.EnsureVaultAsync(userId, id, ct);
		}

		return (await vaults.ListVaultsAsync(userId, ct)).Where(v => vaultIds.Length == 0 || vaultIds.Contains(v.Id)).ToList();
	}

	public async Task WriteAsync(List<VaultDto> chosen, Stream output, CancellationToken ct)
	{
		await using var zip = await ZipArchive.CreateAsync(output, ZipArchiveMode.Create, leaveOpen: true, entryNameEncoding: null, ct);
		zip.Comment = Comment;
		var taken = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
		foreach (var vault in chosen)
		{
			var folder = FolderName(vault.Name, taken);
			// Also there when the vault is empty.
			await AddFolderAsync(zip, folder, ct);
			var entries = await db.Entries.AsNoTracking().Where(e => e.VaultId == vault.Id).OrderBy(e => e.PathKey)
				.Select(e => new { e.Id, e.Path, e.Kind, e.ModifiedAt }).ToListAsync(ct);
			foreach (var entry in entries)
			{
				if (entry.Kind == EntryKind.Folder)
				{
					await AddFolderAsync(zip, $"{folder}/{entry.Path}", ct);
					continue;
				}

				var file = await db.Entries.AsNoTracking().FirstOrDefaultAsync(e => e.Id == entry.Id, ct);
				if (file is null)
				{
					// Deleted since the list was made.
					continue;
				}

				var level = Compressed.Contains(Path.GetExtension(entry.Path)) ? CompressionLevel.NoCompression : CompressionLevel.Fastest;
				var item = zip.CreateEntry($"{folder}/{entry.Path}", level);
				item.LastWriteTime = ZipTime(entry.ModifiedAt);
				await using var stream = await item.OpenAsync(ct);
				await stream.WriteAsync(VaultService.FileBytes(file), ct);
			}
		}
	}

	/// <summary>Opened although nothing is written: otherwise the next entry writes this one, and not in the asynchronous way that the server needs.</summary>
	private static async Task AddFolderAsync(ZipArchive zip, string path, CancellationToken ct)
	{
		await using var _ = await zip.CreateEntry($"{path}/", CompressionLevel.NoCompression).OpenAsync(ct);
	}

	/// <summary>A zip file knows no years before 1980.</summary>
	private static DateTimeOffset ZipTime(DateTime utc) => new(utc.Year is >= 1980 and <= 2107 ? DateTime.SpecifyKind(utc, DateTimeKind.Utc) : new DateTime(1980, 1, 1, 0, 0, 0, DateTimeKind.Utc));

	/// <summary>A name that is a folder on every system, and that no other vault in the file has.</summary>
	public static string FolderName(string name, HashSet<string> taken)
	{
		var clean = string.Concat(name.Select(c => char.IsControl(c) || "\\/:*?\"<>|".Contains(c) ? '-' : c)).Trim(' ', '.');
		clean = clean.Length == 0 ? "Vault" : clean;
		var free = clean;
		for (var nr = 2; !taken.Add(free); nr++)
		{
			free = $"{clean} {nr}";
		}

		return free;
	}
}
