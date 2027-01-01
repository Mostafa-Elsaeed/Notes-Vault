namespace NotesVault.Api.Vaults;

/// <summary>
/// Validates and normalises vault-relative paths. Paths come from users and from plugins,
/// so nothing that could escape the vault or confuse other clients is accepted.
/// </summary>
public static class VaultPath
{
	public const int MaxLength = 1024;
	public const int MaxSegmentLength = 255;

	// Same set Obsidian refuses in file names, so vaults stay exportable to a real Obsidian vault on any OS.
	private static readonly char[] ForbiddenChars = ['*', '"', '\\', '<', '>', ':', '|', '?'];

	public static string Normalize(string? raw)
	{
		if (string.IsNullOrWhiteSpace(raw))
		{
			throw new VaultException(VaultError.BadRequest, "Path is required.");
		}

		var path = raw.Replace('\\', '/').Trim('/');
		if (path.Length == 0)
		{
			throw new VaultException(VaultError.BadRequest, "Path is required.");
		}

		if (path.Length > MaxLength)
		{
			throw new VaultException(VaultError.BadRequest, $"Path is longer than {MaxLength} characters.");
		}

		var segments = path.Split('/');
		foreach (var segment in segments)
		{
			if (segment.Length == 0)
			{
				throw new VaultException(VaultError.BadRequest, "Path contains an empty segment.");
			}

			if (segment is "." or "..")
			{
				throw new VaultException(VaultError.BadRequest, "Relative segments ('.' and '..') are not allowed.");
			}

			if (segment.Length > MaxSegmentLength)
			{
				throw new VaultException(VaultError.BadRequest, $"A path segment is longer than {MaxSegmentLength} characters.");
			}

			if (segment != segment.Trim())
			{
				throw new VaultException(VaultError.BadRequest, "Names cannot start or end with spaces.");
			}

			if (segment.IndexOfAny(ForbiddenChars) >= 0 || segment.Any(char.IsControl))
			{
				throw new VaultException(VaultError.BadRequest,
					"Names cannot contain control characters or any of * \" \\ < > : | ?");
			}
		}

		return string.Join('/', segments);
	}

	public static string Key(string normalizedPath) => normalizedPath.ToLowerInvariant();

	public static string? Parent(string normalizedPath)
	{
		var index = normalizedPath.LastIndexOf('/');
		return index < 0 ? null : normalizedPath[..index];
	}

	/// <summary>All ancestor folders, outermost first: "a/b/c.md" → ["a", "a/b"].</summary>
	public static IEnumerable<string> Ancestors(string normalizedPath)
	{
		var index = normalizedPath.IndexOf('/');
		while (index >= 0)
		{
			yield return normalizedPath[..index];
			index = normalizedPath.IndexOf('/', index + 1);
		}
	}

	/// <summary>Names beside a file that is there already: "a/Note (2).md", "a/Note (3).md" and so on, without end.</summary>
	public static IEnumerable<string> Numbered(string normalizedPath) => Beside(normalizedPath, n => $" ({n + 1})");

	/// <summary>Names for the copy of a file that changed on both sides: "a/Note (conflict 2026-12-31 0930).md", then with a number.</summary>
	public static IEnumerable<string> Conflicts(string normalizedPath, string stamp) =>
		Beside(normalizedPath, n => $" (conflict {stamp}{(n > 1 ? $" {n}" : "")})");

	private static IEnumerable<string> Beside(string normalizedPath, Func<int, string> ending)
	{
		var folder = Parent(normalizedPath) is { } parent ? $"{parent}/" : "";
		var name = Path.GetFileNameWithoutExtension(normalizedPath);
		var extension = Path.GetExtension(normalizedPath);
		for (var n = 1; ; n++)
		{
			yield return $"{folder}{name}{ending(n)}{extension}";
		}
	}

	public static bool IsSameOrDescendant(string candidateKey, string folderKey) =>
		candidateKey == folderKey || candidateKey.StartsWith(folderKey + "/", StringComparison.Ordinal);
}
