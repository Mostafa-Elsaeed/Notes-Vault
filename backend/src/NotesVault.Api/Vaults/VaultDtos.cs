namespace NotesVault.Api.Vaults;

public record VaultDto(Guid Id, string Name, DateTime CreatedAt);

public record VaultNameRequest(string Name);

/// <param name="Ids">The vaults in the order the user wants them.</param>
public record VaultOrderRequest(List<Guid>? Ids);

/// <summary>Mirrors Obsidian's <c>Stat</c> (ctime/mtime in unix milliseconds) plus path, kind and version.</summary>
public record EntryStatDto(string Path, string Kind, long Size, long Ctime, long Mtime, int Version, bool Binary);

public record FileContentDto(string Path, string Content, long Size, long Ctime, long Mtime, int Version);

/// <param name="KeepRevision">Always keep the overwritten text as a version (used when restoring an older one).</param>
/// <param name="Modified">When a new file was last changed, for one that is imported.</param>
public record WriteFileRequest(string Path, string Content, int? ExpectedVersion, bool KeepRevision = false, long? Modified = null);

public record FolderRequest(string Path);

public record PathRequest(string Path);

public record RenameRequest(string From, string To);

public record RevisionDto(Guid Id, long CreatedAt, long Size);

public record RevisionContentDto(Guid Id, long CreatedAt, string Content);

/// <param name="Page">The page of a PDF that the text is written on.</param>
/// <param name="Handwriting">The snippet is from handwriting, as the AI has read it.</param>
public record SearchHitDto(string Path, string? Snippet, int? Page = null, bool Handwriting = false);
