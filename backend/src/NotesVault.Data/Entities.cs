using Microsoft.AspNetCore.Identity;

namespace NotesVault.Data;

/// <summary>Rows that server sync copies between linked servers.</summary>
public interface ISyncTracked
{
	Guid Id { get; }

	/// <summary>When this server last wrote the row (its own clock). Peers read changes since a stamp.</summary>
	DateTime SyncStamp { get; set; }

	/// <summary>The peer link the last write came from, so it is not sent straight back; null for local edits.</summary>
	Guid? SyncSource { get; set; }
}

public class AppUser : IdentityUser<Guid>, ISyncTracked
{
	public DateTime SyncStamp { get; set; }
	public Guid? SyncSource { get; set; }

	/// <summary>Null for accounts created before this column existed.</summary>
	public DateTime? CreatedAt { get; set; } = DateTime.UtcNow;

	/// <summary>Last time the user opened the app (updated at most every few minutes).</summary>
	public DateTime? LastSeenAt { get; set; }

	/// <summary>Set by an admin. A disabled user cannot sign in and their sessions end.</summary>
	public bool IsDisabled { get; set; }

	/// <summary>Deleted on the server that this one receives from: kept here, disabled, until then.</summary>
	public DateTime? DeleteAfter { get; set; }

	/// <summary>Whether the AI may read this user's handwriting, so that search finds it.</summary>
	public bool ReadHandwriting { get; set; }

	/// <summary>How many bytes this user may store, set by an admin. Null uses the server-wide default; 0 means no limit.</summary>
	public long? StorageQuotaBytes { get; set; }

	/// <summary>Set for a demo account: when it is deleted, with everything in it. Demos are not synced to linked servers.</summary>
	public DateTime? DemoUntil { get; set; }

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
public class Vault : ISyncTracked
{
	public Guid Id { get; set; }
	public DateTime SyncStamp { get; set; }
	public Guid? SyncSource { get; set; }
	public Guid OwnerId { get; set; }
	public AppUser? Owner { get; set; }
	public required string Name { get; set; }

	/// <summary>Place in the owner's list. Null until they arrange it: then it comes after the others, by name.</summary>
	public int? Position { get; set; }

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
public class VaultEntry : ISyncTracked
{
	public Guid Id { get; set; }
	public DateTime SyncStamp { get; set; }
	public Guid? SyncSource { get; set; }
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

/// <summary>What belonged to a file that was deleted a short time ago, and is not in the file itself: its versions and its public link.</summary>
public class DeletedFile
{
	public Guid Id { get; set; }
	public Guid VaultId { get; set; }
	public required string PathKey { get; set; }
	public DateTime DeletedAt { get; set; }

	/// <summary>As JSON: nothing but bringing the file back needs it, and so no public link can be found here.</summary>
	public required string Belongings { get; set; }
}

/// <summary>A whiteboard, or the ink on a PDF, whose handwriting was turned into text.</summary>
public class HandwritingFile
{
	public Guid EntryId { get; set; }
	public VaultEntry? Entry { get; set; }

	/// <summary>The version of the file that was read completely; 0 while the first reading is under way.</summary>
	public int Version { get; set; }

	public List<HandwritingPart> Parts { get; set; } = [];
}

/// <summary>What is written on a page of a PDF, or on a part of a whiteboard.</summary>
public class HandwritingPart
{
	public Guid EntryId { get; set; }

	/// <summary>Made from the lines themselves, so what did not change is not read again.</summary>
	public required string Key { get; set; }

	/// <summary>The page of the PDF; for a whiteboard only the order.</summary>
	public int Page { get; set; }

	/// <summary>On one line, so that words are found across the ends of lines. Empty when there is nothing to read.</summary>
	public required string Text { get; set; }
}

/// <summary>A public, read-only link to a note or a folder. It follows the entry when it is renamed and goes away with it.</summary>
public class PublicShare
{
	public Guid Id { get; set; }
	public Guid EntryId { get; set; }
	public VaultEntry? Entry { get; set; }

	/// <summary>The random part of the link's address; whoever has it can open the note.</summary>
	public required string Token { get; set; }

	/// <summary>Null for an open link.</summary>
	public string? PasswordHash { get; set; }

	public DateTime CreatedAt { get; set; }
}

/// <summary>A key that lets an AI app read one vault through the MCP server.</summary>
public class McpKey
{
	public Guid Id { get; set; }
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }

	/// <summary>Which app it is for, as the user calls it.</summary>
	public required string Name { get; set; }

	public required string KeyHash { get; set; }

	/// <summary>Whether the app may suggest edits, which the user then reviews.</summary>
	public bool CanSuggest { get; set; }

	public DateTime CreatedAt { get; set; }
	public DateTime? LastUsedAt { get; set; }
}

/// <summary>A change an AI app asked for, waiting for the user to accept or reject it.</summary>
public class EditSuggestion
{
	public Guid Id { get; set; }
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }

	/// <summary>The note to change; null for a new note.</summary>
	public Guid? EntryId { get; set; }
	public VaultEntry? Entry { get; set; }

	/// <summary>The path when it was suggested. An existing note may have been renamed since.</summary>
	public required string Path { get; set; }

	/// <summary>The text to replace; null for a new note or an addition to the end.</summary>
	public string? OldText { get; set; }

	public required string NewText { get; set; }

	/// <summary>Something for the browser to do, such as a new task, as JSON; null for a change of a note's text. The path is its title then.</summary>
	public string? Action { get; set; }
	public string? Reason { get; set; }

	/// <summary>Name of the key that was used.</summary>
	public required string App { get; set; }

	public DateTime CreatedAt { get; set; }
}

/// <summary>How to reach an AI provider: one user's own connection, or the one the admin shares with everyone.</summary>
public class AiConnection
{
	/// <summary>The user's id, or all zeros for the shared connection.</summary>
	public Guid Id { get; set; }

	/// <summary>Null for the shared connection.</summary>
	public Guid? UserId { get; set; }

	/// <summary>"anthropic", "openai", "gemini" or "custom".</summary>
	public required string Provider { get; set; }

	public required string BaseUrl { get; set; }
	public required string Model { get; set; }

	/// <summary>The API key, encrypted with the server's data-protection keys. Null when the server needs none.</summary>
	public string? EncryptedKey { get; set; }
}

/// <summary>A recording that is, or waits to be, turned into text.</summary>
public class VoiceJob
{
	/// <summary>Chosen by the browser, which marks the place for the text in the note with it.</summary>
	public Guid Id { get; set; }

	public Guid UserId { get; set; }
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }

	/// <summary>The recording in the vault.</summary>
	public required string AudioPath { get; set; }

	/// <summary>The note that the text goes into.</summary>
	public required string NotePath { get; set; }

	/// <summary>Two letters, or empty to find out.</summary>
	public required string Language { get; set; }

	public bool Speakers { get; set; }
	public bool Summarize { get; set; }

	public required string Status { get; set; }

	/// <summary>How far the current stage is, from 0 to 100.</summary>
	public int Progress { get; set; }

	/// <summary>Why it failed, or what is missing although it worked.</summary>
	public string? Message { get; set; }

	/// <summary>The text for the note, once it is ready.</summary>
	public string? Result { get; set; }

	/// <summary>The note with the whole transcript, unless it is short enough to be in the note itself.</summary>
	public string? TranscriptPath { get; set; }

	public DateTime CreatedAt { get; set; }

	/// <summary>When the text became ready.</summary>
	public DateTime? ReadyAt { get; set; }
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

public enum SyncKind
{
	User = 0,
	Vault = 1,
	Entry = 2,
}

/// <summary>Remembers a deleted user, vault or file so the deletion reaches linked servers.</summary>
public class SyncTombstone
{
	public Guid Id { get; set; }
	public SyncKind Kind { get; set; }
	public Guid EntityId { get; set; }

	/// <summary>Files and folders: where it was, so a folder can be matched by path on servers that know it by another id.</summary>
	public Guid? VaultId { get; set; }

	public string? Path { get; set; }

	public DateTime SyncStamp { get; set; }
	public Guid? SyncSource { get; set; }
}

public enum PeerDirection
{
	/// <summary>This server connects to the other one and drives the sync both ways.</summary>
	Outgoing = 0,

	/// <summary>The other server connects here with a key this server issued.</summary>
	Incoming = 1,
}

/// <summary>A link to another Quanta server.</summary>
public class PeerLink
{
	public Guid Id { get; set; }
	public required string Name { get; set; }
	public PeerDirection Direction { get; set; }

	/// <summary>Outgoing: the other server's address.</summary>
	public string? Url { get; set; }

	/// <summary>Outgoing: the key the other server issued, encrypted with this server's data-protection keys.</summary>
	public string? EncryptedKey { get; set; }

	/// <summary>Incoming: SHA-256 of the key handed out (the key itself is shown once and not stored).</summary>
	public string? KeyHash { get; set; }

	public Guid? RemoteServerId { get; set; }
	public string? RemoteName { get; set; }

	/// <summary>
	/// Minutes between automatic syncs (0 = only on demand). The outgoing end keeps the time; the incoming end has a copy
	/// of it, from the last time the other server asked for news.
	/// </summary>
	public int IntervalMinutes { get; set; }

	/// <summary>Incoming: a new interval chosen on this server, until the other one has taken it over.</summary>
	public int? WantedInterval { get; set; }

	/// <summary>Which way changes go, seen from this server.</summary>
	public PeerFlow Flow { get; set; }

	/// <summary>Incoming: <see cref="Flow"/> was chosen on this server, and the other one has not taken it over yet.</summary>
	public bool FlowPending { get; set; }

	/// <summary>Receiving only: since when it is known what the other server has. Null until everything was compared once.</summary>
	public DateTime? MirroredAt { get; set; }

	/// <summary>Outgoing: how far each table has been pulled and pushed (JSON).</summary>
	public string? Cursors { get; set; }

	public DateTime CreatedAt { get; set; }
	public DateTime? LastSyncAt { get; set; }
	public bool? LastSyncOk { get; set; }
	public string? LastMessage { get; set; }
}

public enum PeerFlow
{
	Both = 0,

	/// <summary>This server only receives: its own changes stay here.</summary>
	Receive = 1,

	/// <summary>This server only sends: nothing that happens on the other one changes it.</summary>
	Send = 2,
}

public enum KeptReason
{
	/// <summary>Deleted on the server that this one receives from.</summary>
	DeletedThere = 0,

	/// <summary>Made or changed here, and undone by an admin.</summary>
	Reverted = 1,
}

/// <summary>A file that one-way sync removed from this server. It can be put back for a while.</summary>
public class KeptFile
{
	public Guid Id { get; set; }
	public Guid OwnerId { get; set; }

	/// <summary>The vault may be gone as well, so this is not a foreign key.</summary>
	public Guid VaultId { get; set; }

	public required string VaultName { get; set; }
	public required string Path { get; set; }
	public string? Content { get; set; }
	public byte[]? BinaryContent { get; set; }
	public long Size { get; set; }
	public DateTime KeptAt { get; set; }
	public KeptReason Reason { get; set; }
}

/// <summary>
/// Outgoing links: each file's content hash and path as last agreed with the other server, the common base
/// that tells which side changed a file.
/// </summary>
public class PeerEntryBase
{
	public Guid LinkId { get; set; }
	public Guid EntryId { get; set; }
	public required string Hash { get; set; }
	public required string Path { get; set; }
}

/// <summary>An account merged into another one with the same email on a linked server.</summary>
public class PeerUserAlias
{
	public Guid AliasId { get; set; }
	public Guid UserId { get; set; }
}

/// <summary>A setting that a user has on all devices, such as the shortcuts. Only the app knows what is in it.</summary>
public class UserPreference
{
	public Guid UserId { get; set; }
	public required string Name { get; set; }

	/// <summary>JSON. "null" when the user has gone back to the usual one.</summary>
	public required string Value { get; set; }
}

/// <summary>A browser that gets reminders, at the address that its maker gave it.</summary>
public class PushDevice
{
	public Guid Id { get; set; }
	public Guid UserId { get; set; }
	public required string Endpoint { get; set; }

	/// <summary>SHA-256 of the address: a browser has one user at a time, and addresses are too long for an index.</summary>
	public required string EndpointHash { get; set; }

	/// <summary>The keys of the browser, encrypted with the server's data-protection keys.</summary>
	public required string EncryptedKeys { get; set; }

	public DateTime CreatedAt { get; set; }
}

/// <summary>A calendar that a user has elsewhere, such as at Google. Only its address is kept, not the events.</summary>
public class CalendarFeed
{
	public Guid Id { get; set; }
	public Guid UserId { get; set; }
	public required string Name { get; set; }

	/// <summary>One of the colours of the app.</summary>
	public required string Color { get; set; }

	/// <summary>Whoever has the address can read the calendar. Null for those of a connected account.</summary>
	public string? EncryptedUrl { get; set; }

	public Guid? AccountId { get; set; }

	/// <summary>The id of the calendar at the provider of the account.</summary>
	public string? RemoteId { get; set; }

	/// <summary>Whether the account may change its events.</summary>
	public bool CanChange { get; set; }

	/// <summary>For people, to tell calendars apart: "calendar.google.com".</summary>
	public required string Host { get; set; }

	/// <summary>Whether its events are shown.</summary>
	public bool IsOn { get; set; } = true;

	public DateTime CreatedAt { get; set; }
}

/// <summary>An account at Google or Microsoft that a user has connected, for its calendars.</summary>
public class CalendarAccount
{
	public Guid Id { get; set; }
	public Guid UserId { get; set; }

	/// <summary>"google" or "microsoft".</summary>
	public required string Provider { get; set; }

	/// <summary>Its email address.</summary>
	public required string Name { get; set; }

	/// <summary>With it, this server can read and change the calendars until the user takes it back.</summary>
	public required string EncryptedToken { get; set; }

	/// <summary>The provider does not take the token any more.</summary>
	public bool NeedsSignIn { get; set; }

	public DateTime CreatedAt { get; set; }
}

/// <summary>A task note that has been put into a connected account, so it is not made twice and can be updated or removed when the note changes.</summary>
public class CalendarTaskLink
{
	public Guid Id { get; set; }
	public Guid UserId { get; set; }
	public Guid VaultId { get; set; }
	public Guid AccountId { get; set; }

	/// <summary>The note, by its <c>VaultPath.Key</c>.</summary>
	public required string PathKey { get; set; }

	/// <summary>"task" for a Google task, "event" for a calendar event.</summary>
	public required string Kind { get; set; }

	/// <summary>The task list or calendar at the provider that holds it.</summary>
	public required string RemoteParent { get; set; }

	/// <summary>The id of the task or event at the provider.</summary>
	public required string RemoteId { get; set; }

	/// <summary>A hash of what was last sent, so an unchanged note is not sent again.</summary>
	public required string Hash { get; set; }

	/// <summary>Where the task was made: "quanta" or "google". It says which side may delete it from the other.</summary>
	public required string Origin { get; set; }

	public DateTime UpdatedAt { get; set; }
}

/// <summary>The Google task list a vault's tasks go into, so one vault's tasks do not mix with another's.</summary>
public class CalendarTaskList
{
	public Guid Id { get; set; }
	public Guid UserId { get; set; }
	public Guid VaultId { get; set; }
	public Guid AccountId { get; set; }

	/// <summary>The id of the task list at the provider.</summary>
	public required string RemoteListId { get; set; }
}

/// <summary>When to remind of a task. The app works it out from the notes, and sends the list again when they change.</summary>
public class Reminder
{
	public Guid Id { get; set; }
	public Guid VaultId { get; set; }
	public Vault? Vault { get; set; }
	public DateTime At { get; set; }
	public required string Title { get; set; }

	/// <summary>The note that the task is in.</summary>
	public required string Path { get; set; }

	/// <summary>The feature that it is from, such as "tasks", which can be off now. Null when an older app has sent it.</summary>
	public string? Feature { get; set; }

	/// <summary>Kept for a while, so that a device whose clock is behind does not bring it back.</summary>
	public DateTime? SentAt { get; set; }
}
