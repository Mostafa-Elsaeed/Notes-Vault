using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using AngleSharp;
using AngleSharp.Dom;
using AngleSharp.Html.Parser;

namespace NotesVault.Api.Clipper;

/// <summary>What a saved page says about itself, in a comment at its start.</summary>
/// <param name="View">"saved" or "live": how it opens.</param>
public record SnapshotInfo(string Url, string View, string Saved);

/// <summary>A file as downloaded, for a page that is being saved.</summary>
public record WebFile(byte[] Bytes, string? MediaType, string? Charset, Uri Url);

/// <summary>
/// Turns a page into one HTML file that looks the same and loads nothing: styles, fonts and images are put inside it.
/// Scripts are left out, so what a page only builds with scripts is missing.
/// </summary>
public partial class PageSnapshot(Func<Uri, CancellationToken, Task<WebFile?>> download)
{
	public const int MaxBytes = 30 * 1024 * 1024;
	public const int MaxFiles = 400;
	private const int AtOnce = 10;
	private const string Marker = "<!-- Saved by Notes Vault: ";

	/// <summary>Also inside the file, for when it is opened elsewhere.</summary>
	public const string ContentPolicy = "default-src 'none'; img-src data:; font-src data:; media-src data:; style-src 'unsafe-inline'";

	private readonly ConcurrentDictionary<string, Lazy<Task<WebFile?>>> _files = new();
	private readonly SemaphoreSlim _slots = new(AtOnce);
	private long _room = MaxBytes;
	private int _missing;

	/// <param name="budget">When it ends, what has not arrived is left out.</param>
	public async Task<(string Html, int Missing)> CreateAsync(string html, Uri url, SnapshotInfo info, CancellationToken budget)
	{
		var doc = await new HtmlParser().ParseDocumentAsync(html, CancellationToken.None);
		var baseUrl = CssInliner.Resolve(url, doc.QuerySelector("base[href]")?.GetAttribute("href")) ?? url;
		RemoveActive(doc);

		Task<string?> Embed(Uri u) => EmbedAsync(u, budget);
		async Task<(string, Uri)?> Load(Uri u) =>
			await FetchAsync(u, budget) is { MediaType: not "text/html" } file ? (WebClipper.Decode(file.Bytes, file.Charset), file.Url) : null;

		// Files arrive in parallel, but a document must be changed by one at a time: each task returns its change.
		var work = new List<Task<Action>>();
		foreach (var link in doc.QuerySelectorAll("link").ToList())
		{
			var rel = (link.GetAttribute("rel") ?? "").ToLowerInvariant().Split(' ');
			if (rel.Contains("stylesheet") && !rel.Contains("alternate") && !link.HasAttribute("disabled")
				&& CssInliner.Resolve(baseUrl, link.GetAttribute("href")) is { } href)
			{
				work.Add(SheetAsync(link, href));
			}
			else
			{
				link.Remove();
			}
		}

		async Task<Action> SheetAsync(IElement link, Uri href)
		{
			var css = await Load(href) is var (text, at) ? await CssInliner.InlineAsync(text, at, Embed, Load) : "";
			return () =>
			{
				var style = doc.CreateElement("style");
				style.TextContent = Closed(css);
				if (link.GetAttribute("media") is { } media)
				{
					style.SetAttribute("media", media);
				}

				link.Replace(style);
			};
		}

		foreach (var style in doc.QuerySelectorAll("style").ToList())
		{
			work.Add(CssAsync(style.TextContent, css => style.TextContent = Closed(css)));
		}

		foreach (var element in doc.QuerySelectorAll("[style*='url(']").ToList())
		{
			work.Add(CssAsync(element.GetAttribute("style")!, css => element.SetAttribute("style", css)));
		}

		async Task<Action> CssAsync(string css, Action<string> apply)
		{
			var inlined = await CssInliner.InlineAsync(css, baseUrl, Embed, Load);
			return () => apply(inlined);
		}

		foreach (var image in doc.QuerySelectorAll("img, input[type=image]"))
		{
			work.Add(ImageAsync(image, "src", ImageAddress(image)));
		}

		foreach (var image in doc.QuerySelectorAll("video[poster]"))
		{
			work.Add(ImageAsync(image, "poster", image.GetAttribute("poster")));
		}

		foreach (var image in doc.QuerySelectorAll("svg image"))
		{
			var name = image.HasAttribute("href") ? "href" : "xlink:href";
			work.Add(ImageAsync(image, name, image.GetAttribute(name)));
		}

		async Task<Action> ImageAsync(IElement image, string attribute, string? address)
		{
			if (address?.StartsWith("data:", StringComparison.OrdinalIgnoreCase) != true)
			{
				address = CssInliner.Resolve(baseUrl, address) is { } u ? await Embed(u) : null;
			}

			return () =>
			{
				if (address is null)
				{
					image.RemoveAttribute(attribute);
				}
				else
				{
					image.SetAttribute(attribute, address);
				}
			};
		}

		foreach (var apply in await Task.WhenAll(work))
		{
			apply();
		}

		foreach (var e in doc.QuerySelectorAll("img, picture source").ToList())
		{
			e.RemoveAttribute("srcset");
			e.RemoveAttribute("sizes");
			if (e.LocalName == "source")
			{
				e.Remove();
			}
		}

		Links(doc, baseUrl);
		Head(doc);
		return (Comment(info) + doc.ToHtml(), _missing);
	}

	/// <summary>Reads what a saved page says about itself; null for any other file.</summary>
	public static SnapshotInfo? ReadInfo(ReadOnlySpan<byte> file)
	{
		var start = Encoding.UTF8.GetString(file[..Math.Min(file.Length, 8192)]).TrimStart('\uFEFF');
		var end = start.IndexOf(" -->", StringComparison.Ordinal);
		if (!start.StartsWith(Marker, StringComparison.Ordinal) || end < 0)
		{
			return null;
		}

		try
		{
			return JsonSerializer.Deserialize<SnapshotInfo>(start[Marker.Length..end], JsonSerializerOptions.Web);
		}
		catch (JsonException)
		{
			return null;
		}
	}

	private static string Comment(SnapshotInfo info) =>
		$"{Marker}{JsonSerializer.Serialize(info, JsonSerializerOptions.Web).Replace("--", "\\u002d\\u002d")} -->\n";

	// ---------- files ----------

	private Task<WebFile?> FetchAsync(Uri url, CancellationToken budget)
	{
		var address = url.GetLeftPart(UriPartial.Query);
		if (_files.Count >= MaxFiles && !_files.ContainsKey(address))
		{
			Interlocked.Increment(ref _missing);
			return Task.FromResult<WebFile?>(null);
		}

		return _files.GetOrAdd(address, _ => new Lazy<Task<WebFile?>>(async () =>
		{
			WebFile? file = null;
			try
			{
				await _slots.WaitAsync(budget);
				try
				{
					file = await download(url, budget);
				}
				finally
				{
					_slots.Release();
				}
			}
			catch (OperationCanceledException)
			{
				// Out of time: the page is saved without it.
			}

			if (file is null)
			{
				Interlocked.Increment(ref _missing);
			}

			return file;
		})).Value;
	}

	private async Task<string?> EmbedAsync(Uri url, CancellationToken budget)
	{
		if (await FetchAsync(url, budget) is not { } file || MediaType(file) is not { } type)
		{
			return null;
		}

		// Counted each time it is put in: an icon used by a hundred rules is a hundred times in the file.
		var size = (file.Bytes.Length + 2) / 3 * 4;
		if (Interlocked.Add(ref _room, -size) < 0)
		{
			Interlocked.Add(ref _room, size);
			Interlocked.Increment(ref _missing);
			return null;
		}

		var fragment = type == "image/svg+xml" ? url.Fragment : ""; // a part of a drawing
		return $"data:{type};base64,{Convert.ToBase64String(file.Bytes)}{fragment}";
	}

	private static string? MediaType(WebFile file) => WebClipper.ImageExtension(file.Bytes) switch
	{
		"jpg" => "image/jpeg",
		"svg" => "image/svg+xml",
		{ } image => $"image/{image}",
		null when file.Bytes.AsSpan().StartsWith("wOF2"u8) => "font/woff2",
		null when file.Bytes.AsSpan().StartsWith("wOFF"u8) => "font/woff",
		null when file.Bytes.AsSpan().StartsWith("OTTO"u8) => "font/otf",
		null when file.Bytes.AsSpan().StartsWith((ReadOnlySpan<byte>)[0, 1, 0, 0, 0]) => "font/ttf",
		null when file.Bytes.AsSpan().StartsWith((ReadOnlySpan<byte>)[0, 0, 1, 0]) => "image/x-icon",
		_ => null,
	};

	// ---------- the page ----------

	private static void RemoveActive(IDocument doc)
	{
		// Sheets that a small script switches on once they have loaded.
		foreach (var link in doc.QuerySelectorAll("link[onload]"))
		{
			if (link.GetAttribute("media") == "print")
			{
				link.RemoveAttribute("media");
			}

			if (link.GetAttribute("as") == "style")
			{
				link.SetAttribute("rel", "stylesheet");
			}
		}

		foreach (var e in doc.QuerySelectorAll("script, base, iframe, frame, object, embed, applet, portal, audio, meta[http-equiv], meta[charset], "
			+ "animate, set, animateTransform").ToList())
		{
			e.Remove();
		}

		// What a page has for browsers without scripts is right for this copy. Images that are there already, only waiting for
		// a script to load them, would be shown twice; tiny ones are counters.
		foreach (var alternative in doc.QuerySelectorAll("noscript").ToList())
		{
			foreach (var counter in alternative.QuerySelectorAll("img[width='1'], img[height='1'], img[width='0'], img[height='0']").ToList())
			{
				counter.Remove();
			}

			var isRepeat = alternative.QuerySelector("img") is not null && alternative.ParentElement!.QuerySelectorAll("img")
				.Any(i => !alternative.Contains(i) && i.Attributes.Any(a => a.Name is "data-src" or "data-srcset" or "data-lazy-src" or "data-original"));
			if (isRepeat)
			{
				alternative.Remove();
			}
			else
			{
				alternative.Replace([.. alternative.ChildNodes]);
			}
		}

		foreach (var e in doc.All.ToList())
		{
			foreach (var a in e.Attributes.Where(a => a.Name.StartsWith("on", StringComparison.OrdinalIgnoreCase)
				|| a.Name is "srcdoc" or "ping" or "integrity" or "nonce" or "crossorigin" or "autofocus" or "autoplay").ToList())
			{
				e.RemoveAttribute(a.Name);
			}
		}

		foreach (var e in doc.QuerySelectorAll("video, video source, track"))
		{
			e.RemoveAttribute("src");
		}
	}

	/// <summary>Pages often load their images by script and keep the address elsewhere until then.</summary>
	private static string? ImageAddress(IElement image)
	{
		var src = image.GetAttribute("src");
		if (string.IsNullOrWhiteSpace(src) || src.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
		{
			var sets = new[] { image.GetAttribute("srcset"), image.GetAttribute("data-srcset"), image.GetAttribute("data-lazy-srcset") }
				.Concat(image.ParentElement?.LocalName == "picture"
					? image.ParentElement.QuerySelectorAll("source").SelectMany(s => new[] { s.GetAttribute("srcset"), s.GetAttribute("data-srcset") })
					: []);
			return new[] { "data-src", "data-lazy-src", "data-original" }.Select(image.GetAttribute).FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))
				?? sets.Select(FromSet).FirstOrDefault(v => v is not null)
				?? src;
		}

		return src;
	}

	[GeneratedRegex("""(?<url>\S*[^\s,])(?:\s+(?<size>[\d.]+)[wx])?\s*(?:,|$)""")]
	private static partial Regex SetEntry();

	/// <summary>The largest one that is not needlessly large.</summary>
	private static string? FromSet(string? set) => string.IsNullOrWhiteSpace(set) ? null : SetEntry().Matches(set)
		.Select(m => (Url: m.Groups["url"].Value, Size: double.TryParse(m.Groups["size"].Value, CultureInfo.InvariantCulture, out var n) ? n : 1))
		.OrderBy(e => e.Size > 1600).ThenByDescending(e => e.Size > 1600 ? -e.Size : e.Size)
		.Select(e => e.Url)
		.FirstOrDefault();

	/// <summary>Links open the web in a new tab, and stay inside the page where they point into it.</summary>
	private static void Links(IDocument doc, Uri baseUrl)
	{
		foreach (var a in doc.QuerySelectorAll("a[href], area[href]"))
		{
			var href = a.GetAttribute("href")!.Trim();
			var target = CssInliner.Resolve(baseUrl, href);
			if (href.StartsWith('#') || (target is { Fragment.Length: > 1 }
				&& target.GetLeftPart(UriPartial.Query) == baseUrl.GetLeftPart(UriPartial.Query)))
			{
				a.SetAttribute("href", href.StartsWith('#') ? href : target!.Fragment);
				a.RemoveAttribute("target");
			}
			else if (target is not null)
			{
				a.SetAttribute("href", target.AbsoluteUri);
				a.SetAttribute("target", "_blank");
				a.SetAttribute("rel", "noopener noreferrer");
			}
			else if (!href.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase))
			{
				a.RemoveAttribute("href");
			}
		}

		foreach (var form in doc.QuerySelectorAll("form, [formaction]"))
		{
			form.RemoveAttribute("action");
			form.RemoveAttribute("formaction");
		}
	}

	private static void Head(IDocument doc)
	{
		var policy = doc.CreateElement("meta");
		policy.SetAttribute("http-equiv", "Content-Security-Policy");
		policy.SetAttribute("content", ContentPolicy);
		var charset = doc.CreateElement("meta");
		charset.SetAttribute("charset", "utf-8");
		doc.Head!.Prepend(charset, policy);
	}

	/// <summary>Style sheets are text that ends at the first closing tag.</summary>
	private static string Closed(string css) => css.Replace("</", "<\\/");
}
