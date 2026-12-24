using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using NotesVault.Api.Clipper;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class PageSnapshotTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
	private static readonly string PngData = "data:image/png;base64," + Convert.ToBase64String(Png);

	private readonly List<string> _asked = [];

	/// <summary>Saves a page whose other files are given by address.</summary>
	private async Task<(string Html, int Missing)> SaveAsync(string html, Dictionary<string, object>? files = null, string url = "https://a.example/dir/page")
	{
		var snapshot = new PageSnapshot((u, _) =>
		{
			lock (_asked)
			{
				_asked.Add(u.AbsoluteUri);
			}

			var body = files?.GetValueOrDefault(u.AbsoluteUri);
			return Task.FromResult(body switch
			{
				string s => new WebFile(Encoding.UTF8.GetBytes(s), "text/css", null, u),
				byte[] b => new WebFile(b, null, null, u),
				_ => null,
			});
		});
		return await snapshot.CreateAsync(html, new Uri(url), new SnapshotInfo(url, "saved", "2026-12-24T00:00:00Z"), CancellationToken.None);
	}

	[Fact]
	public async Task Styles_fonts_and_images_are_put_into_the_page()
	{
		var (html, missing) = await SaveAsync("""
			<!doctype html><html><head><link rel="stylesheet" href="/css/main.css" media="screen"><link rel="preload" href="/x.js" as="script">
			<style>.a{background:url(bg.png)}</style></head>
			<body style="background:url('/bg2.png')"><img src="pic.png" srcset="big.png 2x"><img data-src="lazy.png" src="data:image/gif;base64,R0"><img src="gone.png"></body></html>
			""", new()
		{
			["https://a.example/css/main.css"] = """
				@charset "utf-8"; @import url("sub/more.css") screen; /* url(no.png) */
				.b::after{content:"url(text.png)"} .c{background:url( "../img/c.png" ) no-repeat}
				@font-face{font-family:F;src:url(f.eot);src:url(f.woff2) format("woff2"),url(f.ttf)}
				""",
			["https://a.example/css/sub/more.css"] = ".d{background:url(d.png)}",
			["https://a.example/css/sub/d.png"] = Png,
			["https://a.example/img/c.png"] = Png,
			["https://a.example/css/f.woff2"] = "wOF2font"u8.ToArray(),
			["https://a.example/dir/bg.png"] = Png,
			["https://a.example/bg2.png"] = Png,
			["https://a.example/dir/pic.png"] = Png,
			["https://a.example/dir/lazy.png"] = Png,
		});
		Assert.Contains($".a{{background:url(\"{PngData}\")}}", html);
		Assert.Contains($".c{{background:url(\"{PngData}\") no-repeat}}", html);
		Assert.Contains($"@media screen {{.d{{background:url(\"{PngData}\")}}}}", html);
		Assert.Contains("content:\"url(text.png)\"", html);
		Assert.Contains("<style media=\"screen\">", html);
		Assert.Contains("src:url(\"data:font/woff2;base64,", html);
		Assert.Equal(2, html.Split($"<img src=\"{PngData}\"").Length - 1 + (html.Contains("data-src=\"lazy.png\"") ? 1 : 0));
		Assert.Equal(1, missing); // gone.png
		Assert.DoesNotContain(_asked, a => a.EndsWith("f.eot") || a.EndsWith("f.ttf") || a.EndsWith("x.js") || a.EndsWith("no.png"));
	}

	[Fact]
	public async Task Nothing_active_or_external_is_left()
	{
		var (html, _) = await SaveAsync("""
			<html><head><base href="/other/"><meta http-equiv="refresh" content="0;url=https://evil.example"><script>alert(1)</script></head>
			<body onload="alert(2)"><a id="l" href="javascript:alert(3)">x</a><a href="next">next</a><a href="#part">part</a>
			<iframe src="https://evil.example"></iframe><svg><script>alert(4)</script><a><animate attributeName="href" values="javascript:alert(5)"/></a></svg>
			<form action="https://evil.example"><input></form><img src="x.png" onerror="alert(6)">
			<style>p{} </style></body></html>
			""");
		Assert.DoesNotContain("alert", html);
		Assert.DoesNotContain("evil.example", html);
		Assert.Contains("<a href=\"https://a.example/other/next\" target=\"_blank\" rel=\"noopener noreferrer\">", html);
		Assert.Contains("<a href=\"#part\">", html);
		Assert.Contains(PageSnapshot.ContentPolicy, html);
	}

	[Fact]
	public async Task What_a_page_has_for_browsers_without_scripts_is_used()
	{
		var (html, _) = await SaveAsync("""
			<html><head><noscript><style>.wait{display:none}</style></noscript></head><body>
			<div><img class="wait" src="grey.png"><noscript><img id="real" src="photo.png"></noscript></div>
			<div><img id="lazy" data-src="photo.png"><noscript><img id="again" src="photo.png"></noscript></div>
			<noscript><img src="https://count.example/p.gif" width="1" height="1"><script>alert(1)</script></noscript></body></html>
			""", new() { ["https://a.example/dir/photo.png"] = Png });
		Assert.DoesNotContain("noscript", html);
		Assert.Contains("<head><meta charset=\"utf-8\">", html);
		Assert.Contains("<style>.wait{display:none}</style>", html);
		Assert.Contains($"<img id=\"real\" src=\"{PngData}\">", html);
		Assert.Contains("id=\"lazy\"", html);
		Assert.DoesNotContain("id=\"again\"", html);
		Assert.DoesNotContain("alert", html);
		Assert.DoesNotContain(_asked, a => a.Contains("count.example"));
	}

	[Fact]
	public async Task A_style_sheet_cannot_break_out_of_its_place()
	{
		var (html, _) = await SaveAsync("<link rel=stylesheet href=/a.css>", new() { ["https://a.example/a.css"] = "p{}</style><script>alert(1)</script>" });
		var doc = new AngleSharp.Html.Parser.HtmlParser().ParseDocument(html);
		Assert.Empty(doc.QuerySelectorAll("script"));
		Assert.Single(doc.QuerySelectorAll("style"));
	}

	[Fact]
	public async Task Style_sheets_that_import_each_other_come_to_an_end()
	{
		var (html, _) = await SaveAsync("<link rel=stylesheet href=/a.css>", new()
		{
			["https://a.example/a.css"] = "@import 'b.css'; .a{}",
			["https://a.example/b.css"] = "@import 'a.css'; .b{}",
		});
		Assert.Contains(".a{}", html);
		Assert.Equal(2, _asked.Count);
	}

	[Theory]
	[InlineData("https://a.example/?q=--><script>alert(1)</script>")]
	[InlineData("https://a.example/مرحبا")]
	public async Task A_saved_page_knows_where_it_came_from(string url)
	{
		var (html, _) = await SaveAsync("<p>x</p>", url: url);
		Assert.Equal(url, PageSnapshot.ReadInfo(Encoding.UTF8.GetBytes(html))!.Url);
		Assert.DoesNotContain("<script", html);
		Assert.Null(PageSnapshot.ReadInfo("<html></html>"u8));
	}

	private static HttpResponseMessage Page(string html, string? header = null, string? value = null)
	{
		var response = new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(html, Encoding.UTF8, "text/html") };
		if (header is not null)
		{
			response.Headers.TryAddWithoutValidation(header, value);
		}

		return response;
	}

	[Fact]
	public async Task A_page_is_saved_updated_and_served_without_scripts()
	{
		var user = await server.UserClientAsync();
		var vault = (await (await user.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!;
		var api = $"/api/vaults/{vault.Id}/clip/saved-page";
		server.Clipped = r => r.RequestUri!.AbsolutePath == "/p" ? Page("<h1>First</h1><img src=/i.png>")
			: new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Png) };
		var saved = (await (await user.PostAsJsonAsync(api, new { url = "https://a.example/p", folder = "Clips", name = "P", view = "live" }))
			.Content.ReadFromJsonAsync<SavedPageDto>())!;
		Assert.Equal(("Clips/P.html", true, 0), (saved.File.Path, saved.File.Binary, saved.Missing));

		var raw = await user.GetAsync($"/api/vaults/{vault.Id}/raw?path=Clips/P.html");
		var policy = raw.Headers.GetValues("Content-Security-Policy").Single();
		Assert.StartsWith("sandbox ", policy);
		Assert.DoesNotContain("allow-scripts", policy);
		Assert.DoesNotContain("allow-same-origin", policy);
		Assert.Contains(PngData, await raw.Content.ReadAsStringAsync());

		server.Clipped = _ => new HttpResponseMessage(HttpStatusCode.NotFound);
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync(api + "/update", new { path = "Clips/P.html" })).StatusCode);
		Assert.Contains("First", await user.GetStringAsync($"/api/vaults/{vault.Id}/raw?path=Clips/P.html"));
		server.Clipped = _ => Page("<h1>Second</h1>");
		(await user.PostAsJsonAsync(api + "/update", new { path = "Clips/P.html" })).EnsureSuccessStatusCode();
		var bytes = await user.GetByteArrayAsync($"/api/vaults/{vault.Id}/raw?path=Clips/P.html");
		Assert.Contains("Second", Encoding.UTF8.GetString(bytes));
		Assert.Equal(("https://a.example/p", "live"), (PageSnapshot.ReadInfo(bytes)!.Url, PageSnapshot.ReadInfo(bytes)!.View));

		Assert.Equal(HttpStatusCode.NotFound,
			(await (await server.UserClientAsync()).PostAsJsonAsync(api + "/update", new { path = "Clips/P.html" })).StatusCode);
		(await user.PutAsJsonAsync($"/api/vaults/{vault.Id}/files", new { path = "x.html", content = "<p>" })).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync(api + "/update", new { path = "x.html" })).StatusCode);
	}

	[Theory]
	[InlineData(null, null, true)]
	[InlineData("X-Frame-Options", "SAMEORIGIN", false)]
	[InlineData("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'", false)]
	[InlineData("Content-Security-Policy", "frame-ancestors https://b.example", false)]
	[InlineData("Content-Security-Policy", "frame-ancestors *", true)]
	[InlineData("Content-Security-Policy", "default-src 'self'", true)]
	public async Task A_live_page_comes_from_the_site_or_as_a_fresh_copy(string? header, string? value, bool framable)
	{
		server.Clipped = _ => Page("<h1>Now</h1><script>1</script>", header, value);
		var live = (await (await (await server.UserClientAsync()).PostAsJsonAsync("/api/clip/live", new { url = "https://a.example/p" }))
			.Content.ReadFromJsonAsync<LivePageDto>())!;
		Assert.Equal(framable, live.Framable);
		if (framable)
		{
			Assert.Null(live.Html);
		}
		else
		{
			Assert.Contains("Now", live.Html);
			Assert.DoesNotContain("<script", live.Html);
		}
	}
}
