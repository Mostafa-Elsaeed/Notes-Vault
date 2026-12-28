using System.Text.RegularExpressions;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Sharing;

/// <summary>Works out what a shared note may show: its text without hidden parts, and the images it embeds.</summary>
public static partial class ShareContent
{
	private static readonly HashSet<string> ImageExtensions =
		new(StringComparer.OrdinalIgnoreCase) { ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".svg", ".webp", ".avif" };

	public static bool IsImage(string path) => ImageExtensions.Contains(Path.GetExtension(path));

	/// <summary>
	/// The note as visitors get it. Reading view shows neither frontmatter nor HTML comments, so the author would
	/// not notice that they were public: they are left out.
	/// </summary>
	public static string PublicText(string content) =>
		// Whichever starts first wins: a comment shown inside code stays, code inside a comment goes with it.
		CommentOrCode().Replace(StripFrontmatter(content), m => m.Value.TrimStart().StartsWith("<!--", StringComparison.Ordinal) ? "" : m.Value);

	/// <summary>Targets of the image embeds in a note ("Folder/pic.png"), as written, outside code.</summary>
	public static HashSet<string> ImageTargets(string publicText)
	{
		var targets = new HashSet<string>();
		foreach (var (part, isCode) in SplitCode(publicText))
		{
			if (isCode)
			{
				continue;
			}

			foreach (Match m in WikiEmbed().Matches(part))
			{
				targets.Add(m.Groups[1].Value.Split('|')[0].Split('#')[0].Trim());
			}

			foreach (Match m in MarkdownImage().Matches(part))
			{
				targets.Add(Uri.UnescapeDataString(m.Groups[1].Value).Split('#')[0].Trim());
			}
		}

		targets.RemoveWhere(t => !IsImage(t));
		return targets;
	}

	/// <summary>Targets of the links and embeds in a note ("Folder/Other"), as written, outside code.</summary>
	public static HashSet<string> LinkTargets(string publicText)
	{
		var targets = new HashSet<string>();
		foreach (var (part, isCode) in SplitCode(publicText))
		{
			if (isCode)
			{
				continue;
			}

			foreach (Match m in WikiLink().Matches(part))
			{
				targets.Add(m.Groups[1].Value.Split('|')[0].Split('#')[0].Trim());
			}

			foreach (Match m in MarkdownLink().Matches(part))
			{
				targets.Add(Uri.UnescapeDataString(m.Groups[1].Value).Split('#')[0].Trim());
			}
		}

		targets.RemoveWhere(t => t.Length == 0 || t.Contains("://", StringComparison.Ordinal));
		return targets;
	}

	/// <summary>
	/// Finds the file a target means, by the same rules as the app's own links (VaultStore.getFirstLinkpathDest):
	/// an explicit path wins, then a file with that name in the note's folder, then the shortest path.
	/// </summary>
	public static T? Resolve<T>(string target, string notePath, IReadOnlyCollection<T> files, Func<T, string> pathOf)
		where T : class
	{
		var key = VaultPath.Key(target);
		var folder = VaultPath.Parent(VaultPath.Key(notePath));
		T? ByKey(string wanted) => files.FirstOrDefault(f => VaultPath.Key(pathOf(f)) == wanted);

		if ((ByKey(key) ?? ByKey(folder is null ? key : $"{folder}/{key}")) is { } direct)
		{
			return direct;
		}

		if (key.Contains('/'))
		{
			return files.FirstOrDefault(f => ("/" + VaultPath.Key(pathOf(f))).EndsWith("/" + key, StringComparison.Ordinal));
		}

		var matches = files.Where(f => VaultPath.Key(pathOf(f)).Split('/')[^1] == key).ToList();
		return matches.FirstOrDefault(f => VaultPath.Parent(VaultPath.Key(pathOf(f))) == folder)
			?? matches.MinBy(f => pathOf(f).Length);
	}

	private static string StripFrontmatter(string content)
	{
		if (!content.StartsWith("---", StringComparison.Ordinal))
		{
			return content;
		}

		var end = content.IndexOf("\n---", 3, StringComparison.Ordinal);
		if (end < 0)
		{
			return content;
		}

		var after = content.IndexOf('\n', end + 4);
		return after < 0 ? "" : content[(after + 1)..];
	}

	/// <summary>Splits text into code (fenced blocks and inline code) and everything else.</summary>
	private static IEnumerable<(string Part, bool IsCode)> SplitCode(string text)
	{
		var at = 0;
		foreach (Match m in Code().Matches(text))
		{
			yield return (text[at..m.Index], false);
			yield return (m.Value, true);
			at = m.Index + m.Length;
		}

		yield return (text[at..], false);
	}

	private const string CodePattern = @"^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\1[^\n]*$|\z)|`[^`\n]+`";

	[GeneratedRegex(CodePattern, RegexOptions.Multiline)]
	private static partial Regex Code();

	// A comment that is never closed hides the rest of the note only when it starts a line, as in markdown.
	[GeneratedRegex(@"<!--[\s\S]*?-->|^ {0,3}<!--[\s\S]*\z|" + CodePattern, RegexOptions.Multiline)]
	private static partial Regex CommentOrCode();

	[GeneratedRegex(@"!\[\[([^\]\n]+?)\]\]")]
	private static partial Regex WikiEmbed();

	[GeneratedRegex(@"\[\[([^\]\n]+?)\]\]")]
	private static partial Regex WikiLink();

	[GeneratedRegex(@"(?<!!)\[[^\]\n]*\]\(\s*([^)\s]+)[^)\n]*\)")]
	private static partial Regex MarkdownLink();

	[GeneratedRegex(@"!\[[^\]\n]*\]\(\s*([^)\s]+)[^)\n]*\)")]
	private static partial Regex MarkdownImage();
}
