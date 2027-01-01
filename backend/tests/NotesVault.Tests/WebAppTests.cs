using System.Net;
using System.Net.Http.Headers;
using Microsoft.AspNetCore.Hosting;

namespace NotesVault.Tests;

/// <summary>A server with a small copy of what the build of the web app makes.</summary>
public sealed class WebAppFactory : ApiFactory
{
	private readonly DirectoryInfo _root = Directory.CreateTempSubdirectory("notesvault-web-");

	public WebAppFactory()
	{
		foreach (var (path, content) in new Dictionary<string, string>
		{
			["index.html"] = "the app", ["login.html"] = "sign in", ["login.txt"] = "for the router", ["s.html"] = "shared", ["404.html"] = "nothing here",
			["_next/static/chunks/a1.js"] = new('x', 5000), ["pdfjs/cmaps/H.bcmap"] = "map", ["manifest.webmanifest"] = "{}",
		})
		{
			var file = Path.Combine(_root.FullName, path);
			Directory.CreateDirectory(Path.GetDirectoryName(file)!);
			File.WriteAllText(file, content);
		}
	}

	protected override void ConfigureWebHost(IWebHostBuilder builder)
	{
		base.ConfigureWebHost(builder);
		builder.UseWebRoot(_root.FullName);
	}

	protected override void Dispose(bool disposing)
	{
		base.Dispose(disposing);
		if (_root.Exists)
		{
			_root.Delete(recursive: true);
			_root.Refresh();
		}
	}
}

public class WebAppTests(WebAppFactory server) : IClassFixture<WebAppFactory>
{
	private readonly HttpClient _visitor = server.CreateClient();

	private Task<HttpResponseMessage> GetAsync(string url, string accept = "text/html")
	{
		var request = new HttpRequestMessage(HttpMethod.Get, url);
		request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue(accept));
		return _visitor.SendAsync(request);
	}

	[Theory]
	[InlineData("/", "the app")]
	[InlineData("/login", "sign in")]
	[InlineData("/login/", "sign in")]
	[InlineData("/login?next=1", "sign in")]
	[InlineData("/login.txt", "for the router")]
	[InlineData("/s/abc-DEF_1", "shared")]
	[InlineData("/s/abc.def", "shared")]
	public async Task Every_address_has_its_page(string url, string content)
	{
		var response = await GetAsync(url);
		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
		Assert.Equal(content, await response.Content.ReadAsStringAsync());
		Assert.True(response.Headers.CacheControl!.NoCache);
	}

	[Theory]
	[InlineData("/nothing")]
	[InlineData("/s/a/b")]
	[InlineData("/../appsettings.json")]
	[InlineData("/%2e%2e/appsettings.json")]
	[InlineData("/..%2fappsettings.json")]
	public async Task What_does_not_exist_says_so(string url)
	{
		var response = await GetAsync(url);
		Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
		Assert.Equal("nothing here", await response.Content.ReadAsStringAsync());
	}

	[Fact]
	public async Task The_api_answers_for_itself()
	{
		Assert.Equal("application/json", (await GetAsync("/api/health")).Content.Headers.ContentType!.MediaType);
		var unknown = await GetAsync("/api/nothing", "application/json");
		Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
		Assert.Equal("application/problem+json", unknown.Content.Headers.ContentType!.MediaType);
		Assert.Equal(HttpStatusCode.Unauthorized, (await GetAsync("/api/vaults")).StatusCode);
	}

	[Fact]
	public async Task Built_files_are_kept_by_browsers_and_sent_compressed()
	{
		var request = new HttpRequestMessage(HttpMethod.Get, "/_next/static/chunks/a1.js");
		request.Headers.AcceptEncoding.ParseAdd("gzip");
		var response = await _visitor.SendAsync(request);
		Assert.Equal(TimeSpan.FromDays(365), response.Headers.CacheControl!.MaxAge);
		Assert.Equal(["gzip"], response.Content.Headers.ContentEncoding);
	}

	[Theory]
	[InlineData("/pdfjs/cmaps/H.bcmap", "application/octet-stream")]
	[InlineData("/manifest.webmanifest", "application/manifest+json")]
	public async Task Files_have_their_type(string url, string type) => Assert.Equal(type, (await GetAsync(url)).Content.Headers.ContentType!.MediaType);

	[Theory]
	[InlineData("X-Forwarded-Proto", "https", true)]
	[InlineData("X-Forwarded-Proto", "http", false)]
	[InlineData("Origin", "https://localhost", true)]
	[InlineData("Referer", "https://localhost/login", true)]
	[InlineData("Referer", "https://elsewhere.test/", false)]
	[InlineData("Origin", "null", false)]
	public async Task The_sign_in_cookie_is_only_for_https_when_the_browser_uses_it(string header, string value, bool isSecure)
	{
		var email = $"cookie-{Guid.NewGuid():N}@example.test";
		await server.UserClientAsync(email);
		var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login?useCookies=true")
		{
			Content = JsonContent.Create(new { email, password = ApiFactory.Password }),
		};
		request.Headers.Add(header, value);

		var cookie = Assert.Single((await _visitor.SendAsync(request)).Headers.GetValues("Set-Cookie"));

		Assert.Equal(isSecure, cookie.Contains("; secure", StringComparison.OrdinalIgnoreCase));
	}

	[Fact]
	public async Task Other_sites_cannot_put_the_app_in_a_frame_only_shared_notes()
	{
		string? FrameOf(HttpResponseMessage response) => response.Headers.TryGetValues("X-Frame-Options", out var values) ? values.Single() : null;

		Assert.Equal("SAMEORIGIN", FrameOf(await GetAsync("/")));
		Assert.Equal("SAMEORIGIN", FrameOf(await GetAsync("/api/health")));
		Assert.Equal("SAMEORIGIN", FrameOf(await GetAsync("/nothing/here")));
		Assert.Null(FrameOf(await GetAsync("/s/some-token")));
	}
}
