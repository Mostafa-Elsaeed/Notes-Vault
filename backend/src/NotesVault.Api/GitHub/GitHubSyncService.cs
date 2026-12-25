using System.Collections.Concurrent;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.GitHub;

public record GitHubLinkDto(
	bool Linked,
	string? Owner = null,
	string? Repo = null,
	string? Branch = null,
	int IntervalMinutes = 0,
	string? RepoUrl = null,
	long? LastSyncAt = null,
	bool? LastSyncOk = null,
	string? LastMessage = null,
	string? LastCommitSha = null);

/// <summary>Link settings. Repository may be "owner/repo" or a github.com URL; Token may be omitted to keep it.</summary>
public record GitHubLinkRequest(string? Repository, string? Branch, string? Token, int? IntervalMinutes);

public record GitHubSyncResult(int Pulled, int Pushed, int DeletedLocally, int DeletedOnGitHub, int Conflicts,
	string? CommitSha, List<string> Warnings, string Message);

/// <summary>
/// Two-way sync between a vault and a GitHub branch, the way Obsidian Git does it, using the files' state after
/// the previous sync as the common base:
/// <list type="bullet">
/// <item>changed only here → committed to GitHub; changed only on GitHub → written here;</item>
/// <item>changed on both sides → the vault's version stays and GitHub's version is saved next to it as
/// "Name (conflict YYYY-MM-DD HHmm).md", so nothing is lost;</item>
/// <item>deleted on one side and edited on the other → the edit wins.</item>
/// </list>
/// Changes are pushed as one commit that only fast-forwards the branch; if the branch moved meanwhile the sync
/// starts over.
/// </summary>
public partial class GitHubSyncService(
	NotesDbContext db,
	VaultService vaults,
	IHttpClientFactory httpFactory,
	IDataProtectionProvider protection,
	ServerSettingsService settings,
	TimeProvider time,
	ILogger<GitHubSyncService> logger)
{
	public const long MaxFileBytes = VaultEndpoints.MaxUploadBytes;

	private static readonly ConcurrentDictionary<Guid, SemaphoreSlim> Locks = new();

	private static readonly HashSet<string> TextExtensions = new(StringComparer.OrdinalIgnoreCase)
	{
		".md", ".markdown", ".txt", ".json", ".css", ".js", ".mjs", ".ts", ".canvas", ".excalidraw", ".ink", ".csv", ".tsv", ".yml", ".yaml",
		".xml", ".html", ".htm", ".svg", ".base", ".gitignore", ".gitattributes", ".ini", ".toml", ".sh", ".py",
	};

	private IDataProtector Protector => protection.CreateProtector("NotesVault.GitHub.Token");

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	// ---------- link settings ----------

	public async Task<GitHubLinkDto> GetLinkAsync(Guid userId, Guid vaultId, CancellationToken ct = default)
	{
		await EnsureOwnerAsync(userId, vaultId, ct);
		var link = await db.GitHubLinks.AsNoTracking().FirstOrDefaultAsync(l => l.VaultId == vaultId, ct);
		return ToDto(link);
	}

	public async Task<GitHubLinkDto> SaveLinkAsync(Guid userId, Guid vaultId, GitHubLinkRequest request, CancellationToken ct = default)
	{
		await EnsureEnabledAsync(ct);
		await EnsureOwnerAsync(userId, vaultId, ct);
		var (owner, repo) = ParseRepository(request.Repository);
		var interval = request.IntervalMinutes ?? 0;
		if (interval is < 0 or > 24 * 60)
		{
			throw new VaultException(VaultError.BadRequest, "The sync interval must be between 0 and 1440 minutes.");
		}

		var link = await db.GitHubLinks.FirstOrDefaultAsync(l => l.VaultId == vaultId, ct);
		var token = request.Token?.Trim();
		if (string.IsNullOrEmpty(token))
		{
			token = link is null ? null : Unprotect(link.EncryptedToken);
			if (token is null)
			{
				throw new VaultException(VaultError.BadRequest, "Enter a GitHub personal access token.");
			}
		}

		// Check the token and the repository before saving anything.
		var client = Client(owner, repo, token);
		GitHubRepoInfo info;
		try
		{
			info = await client.GetRepoAsync(ct);
		}
		catch (GitHubException e)
		{
			throw new VaultException(VaultError.BadRequest, e.Message);
		}

		if (!info.CanPush)
		{
			throw new VaultException(VaultError.BadRequest,
				$"The token can read {info.FullName} but cannot push to it. Give it Contents: Read and write.");
		}

		var branch = string.IsNullOrWhiteSpace(request.Branch) ? info.DefaultBranch : request.Branch.Trim();
		if (!BranchName().IsMatch(branch) || branch.Contains("..") || branch.EndsWith('/') || branch.EndsWith(".lock"))
		{
			throw new VaultException(VaultError.BadRequest, $"'{branch}' is not a valid branch name.");
		}

		var target = info.FullName.Split('/');
		var retarget = link is null || !string.Equals(link.Owner, target[0], StringComparison.OrdinalIgnoreCase)
			|| !string.Equals(link.Repo, target[1], StringComparison.OrdinalIgnoreCase) || link.Branch != branch;
		if (link is null)
		{
			link = new GitHubLink
			{
				VaultId = vaultId, Owner = target[0], Repo = target[1], Branch = branch, EncryptedToken = "", CreatedAt = Now,
			};
			db.GitHubLinks.Add(link);
		}

		link.Owner = target[0];
		link.Repo = target[1];
		link.Branch = branch;
		link.EncryptedToken = Protector.Protect(token);
		link.IntervalMinutes = interval;
		if (retarget)
		{
			// A different repository or branch: there is no common base with it yet.
			link.LastCommitSha = null;
			link.LastSyncAt = null;
			link.LastSyncOk = null;
			link.LastMessage = null;
			await db.GitHubSyncedFiles.Where(f => f.VaultId == vaultId).ExecuteDeleteAsync(ct);
		}

		await db.SaveChangesAsync(ct);
		return ToDto(link);
	}

	public async Task UnlinkAsync(Guid userId, Guid vaultId, CancellationToken ct = default)
	{
		await EnsureOwnerAsync(userId, vaultId, ct);
		await db.GitHubSyncedFiles.Where(f => f.VaultId == vaultId).ExecuteDeleteAsync(ct);
		await db.GitHubLinks.Where(l => l.VaultId == vaultId).ExecuteDeleteAsync(ct);
	}

	public async Task<GitHubSyncResult> SyncAsync(Guid userId, Guid vaultId, CancellationToken ct = default)
	{
		await EnsureEnabledAsync(ct);
		await EnsureOwnerAsync(userId, vaultId, ct);
		if (!await db.GitHubLinks.AnyAsync(l => l.VaultId == vaultId, ct))
		{
			throw new VaultException(VaultError.NotFound, "This vault is not linked to GitHub.");
		}

		return await SyncVaultAsync(vaultId, ct);
	}

	// ---------- the sync ----------

	/// <summary>Syncs one linked vault and records the outcome on the link. Used by the API and the scheduler.</summary>
	public async Task<GitHubSyncResult> SyncVaultAsync(Guid vaultId, CancellationToken ct = default)
	{
		var gate = Locks.GetOrAdd(vaultId, _ => new SemaphoreSlim(1, 1));
		if (!await gate.WaitAsync(TimeSpan.FromMinutes(5), ct))
		{
			throw new VaultException(VaultError.Conflict, "A sync of this vault is already running.");
		}

		try
		{
			for (var attempt = 1; ; attempt++)
			{
				try
				{
					var result = await RunAsync(vaultId, ct);
					await RecordAsync(vaultId, true, result.Message, ct);
					return result;
				}
				catch (GitHubRaceException) when (attempt < 3)
				{
					db.ChangeTracker.Clear();
				}
				catch (Exception e) when (e is GitHubException or VaultException)
				{
					db.ChangeTracker.Clear();
					await RecordAsync(vaultId, false, e.Message, ct);
					throw e as VaultException ?? new VaultException(VaultError.BadRequest, e.Message);
				}
			}
		}
		finally
		{
			gate.Release();
		}
	}

	private async Task<GitHubSyncResult> RunAsync(Guid vaultId, CancellationToken ct)
	{
		var link = await db.GitHubLinks.AsNoTracking().FirstAsync(l => l.VaultId == vaultId, ct);
		var token = Unprotect(link.EncryptedToken)
			?? throw new GitHubException("The saved token can no longer be read (the server's keys changed). Enter it again.");
		var client = Client(link.Owner, link.Repo, token);
		var warnings = new List<string>();

		// Local files, keyed by lower-case path like the vault itself.
		var localEntries = await db.Entries.AsNoTracking()
			.Where(e => e.VaultId == vaultId && e.Kind == EntryKind.File)
			.ToListAsync(ct);
		var local = localEntries.ToDictionary(e => e.PathKey, e => (Entry: e, Sha: GitHubClient.BlobSha(VaultService.FileBytes(e))));

		var head = await client.GetBranchHeadAsync(link.Branch, ct);
		if (head is null && await client.IsEmptyAsync(ct))
		{
			// GitHub refuses Git Data API writes to an empty repository: make its first commit with one file.
			var first = localEntries.OrderBy(e => e.PathKey).FirstOrDefault();
			if (first is null)
			{
				return Result(0, 0, 0, 0, 0, null, warnings, "The vault and the repository are both empty.");
			}

			head = await client.CreateFirstFileAsync(link.Branch, first.Path, VaultService.FileBytes(first),
				"Notes Vault: first sync", ct);
		}

		var remote = new Dictionary<string, GitHubTreeItem>();
		string? remoteTree = null;
		if (head is not null)
		{
			remoteTree = await client.GetCommitTreeAsync(head, ct);
			foreach (var item in await client.GetFilesAsync(remoteTree, ct))
			{
				string key;
				try
				{
					key = VaultPath.Key(VaultPath.Normalize(item.Path));
				}
				catch (VaultException)
				{
					warnings.Add($"Skipped '{item.Path}' on GitHub: the name is not allowed in a vault.");
					continue;
				}

				if (!remote.TryAdd(key, item))
				{
					warnings.Add($"Skipped '{item.Path}' on GitHub: another file differs from it only in upper/lower case.");
				}
			}
		}

		var baseShas = await db.GitHubSyncedFiles.AsNoTracking()
			.Where(f => f.VaultId == vaultId)
			.ToDictionaryAsync(f => f.PathKey, f => f.BlobSha, ct);

		var pushes = new List<(string Path, byte[]? Bytes)>(); // null bytes = delete on GitHub
		var finalShas = new Dictionary<string, string>();
		int pulled = 0, deletedLocally = 0, conflicts = 0;
		var stamp = time.GetUtcNow().ToString("yyyy-MM-dd HHmm");

		foreach (var key in local.Keys.Union(remote.Keys).Union(baseShas.Keys).ToList())
		{
			var hasLocal = local.TryGetValue(key, out var l);
			var hasRemote = remote.TryGetValue(key, out var r);
			var localSha = hasLocal ? l.Sha : null;
			var remoteSha = hasRemote ? r!.Sha : null;
			var baseSha = baseShas.GetValueOrDefault(key);

			if (localSha == remoteSha)
			{
				if (localSha is not null)
				{
					finalShas[key] = localSha;
				}

				continue;
			}

			var localChanged = localSha != baseSha;
			var remoteChanged = remoteSha != baseSha;

			if (!remoteChanged || (remoteSha is null && hasLocal && localChanged))
			{
				// Only changed here, or deleted on GitHub but edited here: the vault's state goes to GitHub.
				if (hasLocal)
				{
					if (!Fits(l.Entry.Size, l.Entry.Path, warnings))
					{
						continue;
					}

					pushes.Add((hasRemote ? r!.Path : l.Entry.Path, VaultService.FileBytes(l.Entry)));
					finalShas[key] = localSha!;
				}
				else
				{
					pushes.Add((r!.Path, null));
				}

				continue;
			}

			if (!localChanged || localSha is null)
			{
				// Only changed on GitHub, or deleted here but edited on GitHub: GitHub's state comes here.
				if (hasRemote)
				{
					if (!Fits(r!.Size, r.Path, warnings) || !await PullAsync(client, vaultId, r, warnings, ct))
					{
						continue;
					}

					finalShas[key] = remoteSha!;
					pulled++;
				}
				else
				{
					await vaults.RemoveSyncedFileAsync(vaultId, l.Entry.Path, ct);
					deletedLocally++;
				}

				continue;
			}

			// Edited on both sides: keep ours at the path, save theirs as a conflict copy, push both.
			var copyPath = ConflictPath(l.Entry.Path, stamp, local, remote);
			var theirs = await client.GetBlobAsync(r!.Sha, ct);
			var (text, bytes) = Decode(copyPath, theirs);
			await vaults.ApplySyncedFileAsync(vaultId, copyPath, text, bytes, ct);
			pushes.Add((r.Path, VaultService.FileBytes(l.Entry)));
			pushes.Add((copyPath, theirs));
			finalShas[key] = localSha;
			finalShas[VaultPath.Key(copyPath)] = r.Sha;
			conflicts++;
		}

		await vaults.SaveSyncChangesAsync(ct);

		string? newHead = head;
		var pushed = pushes.Count(p => p.Bytes is not null);
		var deletedRemote = pushes.Count(p => p.Bytes is null);
		if (pushes.Count > 0)
		{
			var changes = new List<(string Path, string? Sha)>();
			foreach (var (path, bytes) in pushes)
			{
				changes.Add((path, bytes is null ? null : await client.CreateBlobAsync(bytes, ct)));
			}

			var tree = await client.CreateTreeAsync(remoteTree, changes, ct);
			var message = $"Notes Vault sync: {Summary(pulled, pushed, deletedLocally, deletedRemote, conflicts)}";
			newHead = await client.CreateCommitAsync(message, tree, head, ct);
			if (head is null)
			{
				await client.CreateBranchAsync(link.Branch, newHead, ct);
			}
			else
			{
				await client.UpdateBranchAsync(link.Branch, newHead, ct);
			}
		}

		// The new common base: what both sides hold now.
		await db.GitHubSyncedFiles.Where(f => f.VaultId == vaultId).ExecuteDeleteAsync(ct);
		db.GitHubSyncedFiles.AddRange(finalShas.Select(kv => new GitHubSyncedFile { VaultId = vaultId, PathKey = kv.Key, BlobSha = kv.Value }));
		var tracked = await db.GitHubLinks.FirstAsync(x => x.VaultId == vaultId, ct);
		tracked.LastCommitSha = newHead;
		await db.SaveChangesAsync(ct);

		return Result(pulled, pushed, deletedLocally, deletedRemote, conflicts, newHead, warnings,
			Summary(pulled, pushed, deletedLocally, deletedRemote, conflicts));
	}

	private async Task<bool> PullAsync(GitHubClient client, Guid vaultId, GitHubTreeItem item, List<string> warnings,
		CancellationToken ct)
	{
		var path = VaultPath.Normalize(item.Path);
		var (text, bytes) = Decode(path, await client.GetBlobAsync(item.Sha, ct));
		try
		{
			await vaults.ApplySyncedFileAsync(vaultId, path, text, bytes, ct);
			return true;
		}
		catch (VaultException e)
		{
			warnings.Add($"Skipped '{item.Path}' from GitHub: {e.Message}");
			return false;
		}
	}

	/// <summary>Text files are stored as text so they can be edited and searched; everything else as bytes.</summary>
	private static (string? Text, byte[]? Bytes) Decode(string path, byte[] content)
	{
		if (TextExtensions.Contains(Path.GetExtension(path)) && !content.Contains((byte)0))
		{
			try
			{
				var text = new UTF8Encoding(false, true).GetString(content);
				// Only when it round-trips exactly, so the git blob id stays the same.
				if (Encoding.UTF8.GetBytes(text).AsSpan().SequenceEqual(content))
				{
					return (text, null);
				}
			}
			catch (DecoderFallbackException)
			{
			}
		}

		return (null, content);
	}

	private static string ConflictPath(string path, string stamp,
		Dictionary<string, (VaultEntry Entry, string Sha)> local, Dictionary<string, GitHubTreeItem> remote)
	{
		var folder = VaultPath.Parent(path);
		var name = Path.GetFileNameWithoutExtension(path);
		var ext = Path.GetExtension(path);
		for (var n = 1; ; n++)
		{
			var file = $"{name} (conflict {stamp}{(n > 1 ? $" {n}" : "")}){ext}";
			var candidate = folder is null ? file : $"{folder}/{file}";
			var key = VaultPath.Key(candidate);
			if (!local.ContainsKey(key) && !remote.ContainsKey(key))
			{
				return candidate;
			}
		}
	}

	private static bool Fits(long size, string path, List<string> warnings)
	{
		if (size <= MaxFileBytes)
		{
			return true;
		}

		warnings.Add($"Skipped '{path}': files over {MaxFileBytes / 1024 / 1024} MB are not synced.");
		return false;
	}

	private static string Summary(int pulled, int pushed, int deletedLocally, int deletedRemote, int conflicts)
	{
		var parts = new List<string>();
		if (pulled > 0) parts.Add($"{pulled} pulled");
		if (pushed > 0) parts.Add($"{pushed} pushed");
		if (deletedLocally > 0) parts.Add($"{deletedLocally} deleted here");
		if (deletedRemote > 0) parts.Add($"{deletedRemote} deleted on GitHub");
		if (conflicts > 0) parts.Add($"{conflicts} conflict{(conflicts > 1 ? "s" : "")} kept as copies");
		return parts.Count == 0 ? "Already up to date" : string.Join(", ", parts);
	}

	private static GitHubSyncResult Result(int pulled, int pushed, int deletedLocally, int deletedRemote, int conflicts,
		string? head, List<string> warnings, string message) =>
		new(pulled, pushed, deletedLocally, deletedRemote, conflicts, head, warnings,
			warnings.Count > 0 ? $"{message} ({warnings.Count} skipped)" : message);

	private async Task RecordAsync(Guid vaultId, bool ok, string message, CancellationToken ct)
	{
		var link = await db.GitHubLinks.FirstOrDefaultAsync(l => l.VaultId == vaultId, ct);
		if (link is null)
		{
			return;
		}

		link.LastSyncAt = Now;
		link.LastSyncOk = ok;
		link.LastMessage = message.Length > 2000 ? message[..2000] : message;
		await db.SaveChangesAsync(ct);
		if (!ok)
		{
			logger.LogWarning("GitHub sync of vault {VaultId} failed: {Message}", vaultId, message);
		}
	}

	// ---------- helpers ----------

	private GitHubClient Client(string owner, string repo, string token) =>
		new(httpFactory.CreateClient(GitHubClient.HttpClientName), owner, repo, token);

	private string? Unprotect(string encrypted)
	{
		try
		{
			return Protector.Unprotect(encrypted);
		}
		catch (System.Security.Cryptography.CryptographicException)
		{
			return null;
		}
	}

	private async Task EnsureOwnerAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		if (!await db.Vaults.AnyAsync(v => v.Id == vaultId && v.OwnerId == userId, ct))
		{
			throw new VaultException(VaultError.NotFound, "Vault not found.");
		}
	}

	private async Task EnsureEnabledAsync(CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).GitHubSyncEnabled)
		{
			throw new VaultException(VaultError.BadRequest, "GitHub sync is turned off on this server.");
		}
	}

	public static (string Owner, string Repo) ParseRepository(string? value)
	{
		var text = value?.Trim() ?? "";
		var match = RepositoryPattern().Match(text);
		if (!match.Success)
		{
			throw new VaultException(VaultError.BadRequest, "Enter the repository as owner/name or as its github.com URL.");
		}

		return (match.Groups["owner"].Value, match.Groups["repo"].Value);
	}

	private static GitHubLinkDto ToDto(GitHubLink? link) => link is null
		? new GitHubLinkDto(false)
		: new GitHubLinkDto(true, link.Owner, link.Repo, link.Branch, link.IntervalMinutes,
			$"https://github.com/{link.Owner}/{link.Repo}/tree/{link.Branch}",
			link.LastSyncAt is { } at ? new DateTimeOffset(DateTime.SpecifyKind(at, DateTimeKind.Utc)).ToUnixTimeMilliseconds() : null,
			link.LastSyncOk, link.LastMessage, link.LastCommitSha);

	[GeneratedRegex(@"^(?:https?://github\.com/)?(?<owner>[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/(?<repo>[A-Za-z0-9._-]{1,100}?)(?:\.git)?/?$")]
	private static partial Regex RepositoryPattern();

	[GeneratedRegex(@"^[A-Za-z0-9._/-]{1,255}$")]
	private static partial Regex BranchName();
}
