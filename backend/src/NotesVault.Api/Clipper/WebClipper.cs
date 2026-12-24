using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Clipper;

public record ClipPageRequest(string? Url);

/// <param name="Secure">The app itself runs on https, where browsers refuse to show an http page inside it.</param>
public record LivePageRequest(string? Url, bool Secure = false);

/// <param name="Url">Where the page was found in the end, after redirects.</param>
public record ClippedPageDto(string Url, string Html);

/// <param name="Name">File name without extension. A number is added when it is taken.</param>
public record ClipImageRequest(string? Url, string? Folder, string? Name);

/// <param name="View">"saved" or "live": how the page opens.</param>
public record SavePageRequest(string? Url, string? Folder, string? Name, string? View);

public record UpdatePageRequest(string? Path);

/// <param name="Missing">Files of the page that could not be saved with it.</param>
public record SavedPageDto(EntryStatDto File, int Missing);

/// <param name="Framable">The site lets other sites show it, so the browser can open it directly.</param>
/// <param name="Html">Otherwise the page as it is now, without scripts.</param>
public record LivePageDto(string Url, bool Framable, string? Html);

/// <summary>Downloads web pages and their images for the web clipper. The browser turns a page into a note.</summary>
public partial class WebClipper(IHttpClientFactory http, VaultService vaults, ServerSettingsService settings, TimeProvider time,
	ILogger<WebClipper> log)
{
	public const string HttpClientName = "clipper";
	public const int MaxPageBytes = 8 * 1024 * 1024;
	public const int MaxImageBytes = 15 * 1024 * 1024;

	public const int MaxPageFileBytes = 10 * 1024 * 1024;

	private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(25);

	/// <summary>For a page with all its files. The web server in front gives up after 30 seconds without an answer.</summary>
	private static readonly TimeSpan SnapshotTime = TimeSpan.FromSeconds(22);

	static WebClipper() => Encoding.RegisterProvider(CodePagesEncodingProvider.Instance); // windows-1256, shift_jis...

	public async Task<ClippedPageDto> GetPageAsync(string? rawUrl, CancellationToken ct)
	{
		var (page, html) = await DownloadPageAsync(rawUrl, ct);
		return new ClippedPageDto(page.Url.AbsoluteUri, html);
	}

	private async Task<(Download Page, string Html)> DownloadPageAsync(string? rawUrl, CancellationToken ct)
	{
		await EnsureEnabledAsync(ct);
		var page = await DownloadAsync(ParseUrl(rawUrl), "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", MaxPageBytes, ct);
		if (page.MediaType is { } media && media is not ("text/html" or "application/xhtml+xml"))
		{
			throw Bad($"This address is not a web page ({media}).");
		}

		return (page, Decode(page.Bytes, page.Charset));
	}

	// ---------- whole pages ----------

	public async Task<SavedPageDto> SavePageAsync(Guid userId, Guid vaultId, SavePageRequest request, CancellationToken ct)
	{
		var free = await FreePathAsync(userId, vaultId, request.Folder, request.Name, ct);
		var (bytes, missing) = await SnapshotAsync(request.Url, request.View == "live" ? "live" : "saved", ct);
		return new SavedPageDto(await vaults.WriteBinaryAsync(userId, vaultId, free("html"), bytes, ct), missing);
	}

	/// <summary>Replaces a saved page by the page as it is now. The old copy stays when that fails.</summary>
	public async Task<SavedPageDto> UpdatePageAsync(Guid userId, Guid vaultId, string? path, CancellationToken ct)
	{
		var (old, oldPath) = await vaults.ReadBinaryAsync(userId, vaultId, path, ct);
		var info = PageSnapshot.ReadInfo(old) ?? throw Bad("This file was not saved by the web clipper.");
		var (bytes, missing) = await SnapshotAsync(info.Url, info.View == "live" ? "live" : "saved", ct);
		return new SavedPageDto(await vaults.WriteBinaryAsync(userId, vaultId, oldPath, bytes, ct), missing);
	}

	public async Task<LivePageDto> GetLivePageAsync(LivePageRequest request, CancellationToken ct)
	{
		using var budget = Budget(ct);
		var (page, html) = await DownloadPageAsync(request.Url, ct);
		return page.Framable && !(request.Secure && page.Url.Scheme == "http")
			? new LivePageDto(page.Url.AbsoluteUri, true, null)
			: new LivePageDto(page.Url.AbsoluteUri, false, (await SnapshotAsync(page, html, "live", budget.Token, ct)).Html);
	}

	private async Task<(byte[] Bytes, int Missing)> SnapshotAsync(string? rawUrl, string view, CancellationToken ct)
	{
		using var budget = Budget(ct);
		var (page, html) = await DownloadPageAsync(rawUrl, ct);
		var (saved, missing) = await SnapshotAsync(page, html, view, budget.Token, ct);
		// With a byte order mark: browsers look for the encoding in the first kilobyte only, which a long address can fill.
		return ([.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(saved)], missing);
	}

	private async Task<(string Html, int Missing)> SnapshotAsync(Download page, string html, string view, CancellationToken budget, CancellationToken ct)
	{
		var info = new SnapshotInfo(page.Url.AbsoluteUri, view, time.GetUtcNow().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"));
		var result = await new PageSnapshot(async (url, token) =>
		{
			try
			{
				var file = await DownloadAsync(url, "*/*", MaxPageFileBytes, token, referrer: page.Url);
				return new WebFile(file.Bytes, file.MediaType, file.Charset, file.Url);
			}
			catch (VaultException)
			{
				return null;
			}
		}).CreateAsync(html, page.Url, info, budget);
		ct.ThrowIfCancellationRequested();
		return result;
	}

	private static CancellationTokenSource Budget(CancellationToken ct)
	{
		var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
		budget.CancelAfter(SnapshotTime);
		return budget;
	}

	// ---------- images of an article ----------

	public async Task<EntryStatDto> SaveImageAsync(Guid userId, Guid vaultId, ClipImageRequest request, CancellationToken ct)
	{
		// Checked before the download, so nobody can use this to fetch without saving.
		var free = await FreePathAsync(userId, vaultId, request.Folder, request.Name, ct);
		await EnsureEnabledAsync(ct);
		var image = await DownloadAsync(ParseUrl(request.Url), "image/avif,image/webp,image/*,*/*;q=0.5", MaxImageBytes, ct);
		var extension = ImageExtension(image.Bytes) ?? throw Bad("This address is not an image.");
		return await vaults.WriteBinaryAsync(userId, vaultId, free(extension), image.Bytes, ct);
	}

	/// <summary>Finds a path that is not taken, once the extension is known.</summary>
	private async Task<Func<string, string>> FreePathAsync(Guid userId, Guid vaultId, string? rawFolder, string? rawName, CancellationToken ct)
	{
		var folder = string.IsNullOrWhiteSpace(rawFolder) ? "" : VaultPath.Normalize(rawFolder) + "/";
		var name = VaultPath.Normalize(rawName);
		var taken = (await vaults.ListEntriesAsync(userId, vaultId, ct)).Select(e => VaultPath.Key(e.Path)).ToHashSet();
		return extension =>
		{
			var path = $"{folder}{name}.{extension}";
			for (var i = 1; taken.Contains(VaultPath.Key(path)); i++)
			{
				path = $"{folder}{name} {i}.{extension}";
			}

			return path;
		};
	}

	// ---------- downloading ----------

	private sealed record Download(byte[] Bytes, string? MediaType, string? Charset, Uri Url, bool Framable);

	private async Task EnsureEnabledAsync(CancellationToken ct)
	{
		if (!(await settings.GetAsync(ct)).ClipperEnabled)
		{
			throw Bad("The admin has turned the web clipper off on this server.");
		}
	}

	private static Uri ParseUrl(string? raw) =>
		Uri.TryCreate(raw?.Trim(), UriKind.Absolute, out var url) && url.Scheme is ("http" or "https") && url.UserInfo.Length == 0
			? url
			: throw Bad("Enter a web address, for example https://example.com/article.");

	/// <summary>Uses nothing that is not safe to use from several threads at once.</summary>
	private async Task<Download> DownloadAsync(Uri url, string accept, int maxBytes, CancellationToken ct, Uri? referrer = null)
	{
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
		timeout.CancelAfter(Timeout);
		try
		{
			using var request = new HttpRequestMessage(HttpMethod.Get, url);
			request.Headers.TryAddWithoutValidation("Accept", accept);
			request.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (compatible; NotesVault web clipper)");
			if (referrer is not null)
			{
				request.Headers.Referrer = new Uri(referrer.GetLeftPart(UriPartial.Authority)); // some sites only give images to their own pages
			}

			using var response = await http.CreateClient(HttpClientName).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
			if (!response.IsSuccessStatusCode)
			{
				throw Bad(response.StatusCode switch
				{
					HttpStatusCode.NotFound or HttpStatusCode.Gone => "The site says this page does not exist.",
					HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests =>
						"The site does not let this server read the page. It may need a sign-in, or block automatic requests.",
					var status => $"The site answered with an error ({(int)status}).",
				});
			}

			await using var body = await response.Content.ReadAsStreamAsync(timeout.Token);
			using var buffer = new MemoryStream();
			var chunk = new byte[81920];
			int read;
			while ((read = await body.ReadAsync(chunk, timeout.Token)) > 0)
			{
				// Counted after unpacking: a small compressed file can hold a huge one.
				if (buffer.Length + read > maxBytes)
				{
					throw Bad($"This is larger than {maxBytes / 1024 / 1024} MB.");
				}

				buffer.Write(chunk, 0, read);
			}

			var type = response.Content.Headers.ContentType;
			return new Download(buffer.ToArray(), type?.MediaType, type?.CharSet, response.RequestMessage?.RequestUri ?? url, IsFramable(response));
		}
		catch (OperationCanceledException) when (!ct.IsCancellationRequested)
		{
			throw Bad("The site took too long to answer.");
		}
		catch (Exception e) when (e is HttpRequestException or IOException or InvalidDataException)
		{
			log.LogInformation("Clipping failed: {Message}", e.Message);
			throw Bad(e is PublicWeb.BlockedException || e.InnerException is PublicWeb.BlockedException
				? "This address is on a private network, which the clipper may not reach."
				: "Could not reach this address.");
		}
	}

	private static bool IsFramable(HttpResponseMessage response)
	{
		if (response.Headers.Contains("X-Frame-Options"))
		{
			return false;
		}

		return !response.Headers.TryGetValues("Content-Security-Policy", out var policies) || policies
			.SelectMany(p => p.Split(',', ';'))
			.Select(d => d.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries))
			.Where(d => d.Length > 0 && d[0].Equals("frame-ancestors", StringComparison.OrdinalIgnoreCase))
			.All(d => d.Contains("*"));
	}

	private static VaultException Bad(string message) => new(VaultError.BadRequest, message);

	/// <summary>Finds a page's text encoding like browsers do: byte order mark, then the HTTP header, then the page itself.</summary>
	public static string Decode(byte[] bytes, string? charset)
	{
		var encoding = Find(charset);
		if (encoding is null)
		{
			var head = Encoding.Latin1.GetString(bytes, 0, Math.Min(bytes.Length, 4096));
			encoding = Find(MetaCharset().Match(head).Groups[1].Value);
			// A page that can be read as ASCII cannot be UTF-16, whatever it says.
			encoding = encoding is UnicodeEncoding ? null : encoding;
		}

		using var reader = new StreamReader(new MemoryStream(bytes), encoding ?? Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
		return reader.ReadToEnd();
	}

	[GeneratedRegex("""<meta\s[^>]*charset\s*=\s*["']?\s*([\w-]+)""", RegexOptions.IgnoreCase)]
	private static partial Regex MetaCharset();

	private static Encoding? Find(string? name)
	{
		try
		{
			return string.IsNullOrWhiteSpace(name) ? null : Encoding.GetEncoding(name.Trim('"', '\'', ' '));
		}
		catch (ArgumentException)
		{
			return null;
		}
	}

	/// <summary>Told by the content: servers often send a wrong type, and a file's name decides how it is shown.</summary>
	public static string? ImageExtension(ReadOnlySpan<byte> bytes)
	{
		if (bytes.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47]))
		{
			return "png";
		}

		if (bytes.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]))
		{
			return "jpg";
		}

		if (bytes.StartsWith("GIF8"u8))
		{
			return "gif";
		}

		if (bytes.Length > 12 && bytes.StartsWith("RIFF"u8) && bytes[8..].StartsWith("WEBP"u8))
		{
			return "webp";
		}

		if (bytes.Length > 12 && bytes[4..].StartsWith("ftypavi"u8))
		{
			return "avif";
		}

		var start = Encoding.UTF8.GetString(bytes[..Math.Min(bytes.Length, 1024)]).TrimStart('\uFEFF', ' ', '\r', '\n', '\t');
		return start.StartsWith("<svg", StringComparison.OrdinalIgnoreCase)
			|| ((start.StartsWith("<?xml", StringComparison.Ordinal) || start.StartsWith("<!--", StringComparison.Ordinal)
				|| start.StartsWith("<!DOCTYPE svg", StringComparison.OrdinalIgnoreCase)) && start.Contains("<svg", StringComparison.OrdinalIgnoreCase))
			? "svg"
			: null;
	}
}
