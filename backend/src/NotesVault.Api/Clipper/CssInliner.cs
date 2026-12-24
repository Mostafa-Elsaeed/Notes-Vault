using System.Text;
using System.Text.RegularExpressions;

namespace NotesVault.Api.Clipper;

/// <summary>Rewrites the addresses in a style sheet so that it needs nothing from the web.</summary>
public static partial class CssInliner
{
	private const int MaxImportDepth = 5;

	// Comments and strings are matched too, so that what looks like an address inside one is left alone.
	[GeneratedRegex("""
		(?<comment>/\*.*?(?:\*/|$))
		|@charset\s[^;]*;
		|(?<import>@import)\s+(?:url\(\s*(?:"(?<a>[^"]*)"|'(?<a>[^']*)'|(?<a>[^)"'\s]*))\s*\)|"(?<a>[^"]*)"|'(?<a>[^']*)')(?<rest>[^;]*)(?:;|$)
		|(?<url>\burl)\(\s*(?:"(?<b>(?:[^"\\]|\\.)*)"|'(?<b>(?:[^'\\]|\\.)*)'|(?<b>[^)"'\s]*))\s*\)
		|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'
		""", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.IgnorePatternWhitespace)]
	private static partial Regex Tokens();

	[GeneratedRegex("""@font-face\s*\{[^}]*\}""", RegexOptions.IgnoreCase)]
	private static partial Regex FontFace();

	[GeneratedRegex("""\bsrc\s*:[^;}]*;?""", RegexOptions.IgnoreCase)]
	private static partial Regex FontSource();

	[GeneratedRegex("""url\(\s*["']?[^)"']*\.woff2[^)]*\)|url\([^)]*\)(?=\s*format\(\s*["']?woff2)""", RegexOptions.IgnoreCase)]
	private static partial Regex Woff2();

	[GeneratedRegex("""^\s*layer(?:\((?<name>[^)]*)\))?""", RegexOptions.IgnoreCase)]
	private static partial Regex Layer();

	[GeneratedRegex("""^\s*supports\((?<condition>(?:[^()]|\([^()]*\))*)\)""", RegexOptions.IgnoreCase)]
	private static partial Regex Supports();

	/// <param name="css">A style sheet, or the content of a style attribute.</param>
	/// <param name="baseUrl">What its relative addresses count from.</param>
	/// <param name="embed">Returns a file as a data: address, or null.</param>
	/// <param name="load">Returns an imported style sheet, or null.</param>
	public static async Task<string> InlineAsync(string css, Uri baseUrl, Func<Uri, Task<string?>> embed,
		Func<Uri, Task<(string Css, Uri Url)?>> load, int depth = 0)
	{
		css = FontFace().Replace(css, OnlyWoff2);
		var result = new StringBuilder(css.Length);
		var at = 0;
		foreach (Match m in Tokens().Matches(css))
		{
			result.Append(css, at, m.Index - at);
			at = m.Index + m.Length;
			if (m.Groups["import"].Success)
			{
				if (depth < MaxImportDepth && Resolve(baseUrl, m.Groups["a"].Value) is { } url && await load(url) is { } sheet)
				{
					result.Append(Wrap(await InlineAsync(sheet.Css, sheet.Url, embed, load, depth + 1), m.Groups["rest"].Value));
				}
			}
			else if (m.Groups["url"].Success)
			{
				var address = m.Groups["b"].Value.Trim();
				if (address.StartsWith("data:", StringComparison.OrdinalIgnoreCase) || address.StartsWith('#'))
				{
					result.Append(m.Value);
				}
				else
				{
					var data = Resolve(baseUrl, address.Replace("\\", "")) is { } url ? await embed(url) : null;
					result.Append(data is null ? "url(\"data:,\")" : $"url(\"{data}\")");
				}
			}
			else if (!m.Groups["comment"].Success && m.Value[0] != '@')
			{
				result.Append(m.Value); // a string
			}
		}

		return result.Append(css, at, css.Length - at).ToString();
	}

	/// <summary>Fonts are offered in several formats; every browser of today takes woff2, the smallest.</summary>
	private static string OnlyWoff2(Match face)
	{
		if (face.Value.Contains("data:", StringComparison.OrdinalIgnoreCase))
		{
			return face.Value;
		}

		var sources = FontSource().Matches(face.Value);
		var best = sources.Select(s => Woff2().Match(s.Value)).FirstOrDefault(m => m.Success);
		if (best is null)
		{
			return face.Value;
		}

		var first = true;
		return FontSource().Replace(face.Value, _ =>
		{
			var keep = first ? $"src:{best.Value} format(\"woff2\");" : "";
			first = false;
			return keep;
		});
	}

	/// <summary>An import can carry a layer and conditions: @import "x" layer(base) supports(...) screen.</summary>
	private static string Wrap(string css, string rest)
	{
		string? layer = null, supports = null;
		if (Layer().Match(rest) is { Success: true } l)
		{
			layer = l.Groups["name"].Value;
			rest = rest[l.Length..];
		}

		if (Supports().Match(rest) is { Success: true } s)
		{
			supports = s.Groups["condition"].Value;
			rest = rest[s.Length..];
		}

		css = layer is null ? css : $"@layer {layer} {{{css}}}";
		css = supports is null ? css : $"@supports {(supports.TrimStart().StartsWith('(') ? supports : $"({supports})")} {{{css}}}";
		return string.IsNullOrWhiteSpace(rest) ? css + "\n" : $"@media {rest.Trim()} {{{css}}}\n";
	}

	public static Uri? Resolve(Uri baseUrl, string? address) =>
		!string.IsNullOrWhiteSpace(address) && Uri.TryCreate(baseUrl, address.Trim(), out var url) && url.Scheme is ("http" or "https") ? url : null;
}
