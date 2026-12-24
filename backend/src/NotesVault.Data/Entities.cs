using Microsoft.AspNetCore.Identity;

namespace NotesVault.Data;

public class AppUser : IdentityUser<Guid>
{
	/// <summary>Null for accounts created before this column existed.</summary>
	public DateTime? CreatedAt { get; set; } = DateTime.UtcNow;

	/// <summary>Last time the user opened the app (updated at most every few minutes).</summary>
	public DateTime? LastSeenAt { get; set; }

	/// <summary>Set by an admin. A disabled user cannot sign in and their sessions end.</summary>
	public bool IsDisabled { get; set; }

	public List<Vault> Vaults { get; set; } = [];
}

/// <summary>Server-wide settings changed from the admin panel. Values are strings (JSON for structured ones).</summary>
public class ServerSetting
{
	public required string Key { get; set; }
	public required string Value { get; set; }
}

/// <summary>
/// A vault is the unit Obsidian works with: a tree of files and folders.
/// Here it is stored in the database instead of on disk, and every vault belongs to one user.
/// </summary>
public class Vault
{
	public Guid Id { get; set; }
	public Guid OwnerId { get; set; }
	public AppUser? Owner { get; set; }
	public required string Name { get; set; }
	public DateTime CreatedAt { get; set; }
	public List<VaultEntry> Entries { get; set; } = [];
}

public enum EntryKind
{
	File = 0,
	Folder = 1,
}

/// <summary>
/// One file or folder in a vault, addressed by its vault-relative path (e.g. "Projects/Ideas.md"),
/// the same way Obsidian's TAbstractFile is. Plugin data and settings live in the vault too, under ".obsidian/".
/// </summary>
public class VaultEntry
{
	public Guid Id { get; set; }
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }

	/// <summary>Normalised path as the user typed it ("Folder/Note.md").</summary>
	public required string Path { get; set; }

	/// <summary>Lower-case path, unique per vault. Keeps uniqueness rules identical on SQLite and PostgreSQL.</summary>
	public required string PathKey { get; set; }

	public EntryKind Kind { get; set; }

	/// <summary>Text content for text files (markdown, json, css, js...).</summary>
	public string? Content { get; set; }

	/// <summary>Bytes for binary attachments (images, pdf...). Null for text files and folders.</summary>
	public byte[]? BinaryContent { get; set; }

	public long Size { get; set; }
	public DateTime CreatedAt { get; set; }
	public DateTime ModifiedAt { get; set; }

	/// <summary>Incremented on every write; used for optimistic concurrency between tabs/devices.</summary>
	public int Version { get; set; }

	public List<EntryRevision> Revisions { get; set; } = [];
}

/// <summary>Snapshot of a text file's previous content (note history, as in Trilium).</summary>
public class EntryRevision
{
	public Guid Id { get; set; }
	public Guid EntryId { get; set; }
	public VaultEntry? Entry { get; set; }
	public required string Content { get; set; }
	public DateTime CreatedAt { get; set; }
}

/// <summary>A vault's link to a GitHub repository for two-way sync (one link per vault).</summary>
public class GitHubLink
{
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }

	public required string Owner { get; set; }
	public required string Repo { get; set; }
	public required string Branch { get; set; }

	/// <summary>The personal access token, encrypted with the server's data-protection keys.</summary>
	public required string EncryptedToken { get; set; }

	/// <summary>Minutes between automatic syncs; 0 means only when the user asks.</summary>
	public int IntervalMinutes { get; set; }

	/// <summary>The branch head at the end of the last successful sync.</summary>
	public string? LastCommitSha { get; set; }

	public DateTime? LastSyncAt { get; set; }
	public bool? LastSyncOk { get; set; }
	public string? LastMessage { get; set; }
	public DateTime CreatedAt { get; set; }
}

/// <summary>
/// The git blob id of each file as it was after the last sync: the common base that tells which side changed
/// a file since then (like the index in a git working copy).
/// </summary>
public class GitHubSyncedFile
{
	public Guid VaultId { get; set; }
	public required string PathKey { get; set; }
	public required string BlobSha { get; set; }
}
