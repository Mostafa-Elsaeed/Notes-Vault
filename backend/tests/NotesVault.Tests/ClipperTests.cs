using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text;
using NotesVault.Api.Admin;
using NotesVault.Api.Clipper;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class ClipperTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];

	private static HttpResponseMessage Reply(byte[] body, string? type)
	{
		var content = new ByteArrayContent(body);
		content.Headers.ContentType = type is null ? null : MediaTypeHeaderValue.Parse(type);
		return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
	}

	private static Task<HttpResponseMessage> PageAsync(HttpClient client, string url) => client.PostAsJsonAsync("/api/clip/page", new { url });

	private static async Task<VaultDto> VaultAsync(HttpClient client) =>
		(await (await client.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!;

	[Theory]
	[InlineData("windows-1256", "text/html", true)]
	[InlineData("windows-1256", "text/html; charset=windows-1256", false)]
	[InlineData("utf-8", "text/html", false)]
	[InlineData("utf-8", null, true)]
	public async Task A_page_arrives_as_text_whatever_its_encoding(string encoding, string? type, bool meta)
	{
		Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
		var html = $"<html><head>{(meta ? $"<meta charset=\"{encoding}\">" : "")}</head><body>مرحبا</body></html>";
		server.Clipped = _ => Reply(Encoding.GetEncoding(encoding).GetBytes(html), type);
		var user = await server.UserClientAsync();
		var page = await (await PageAsync(user, " https://news.example/a ")).Content.ReadFromJsonAsync<ClippedPageDto>();
		Assert.Equal(html, page!.Html);
		Assert.Equal("https://news.example/a", page.Url);
	}

	[Fact]
	public async Task What_is_not_a_readable_page_is_explained()
	{
		var user = await server.UserClientAsync();
		async Task FailsAsync(string expected, string url = "https://x.example/")
		{
			var response = await PageAsync(user, url);
			Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
			Assert.Contains(expected, await response.Content.ReadAsStringAsync());
		}

		server.Clipped = _ => Reply(Png, "text/html");
		foreach (var url in new[] { "", "example.com", "file:///etc/passwd", "ftp://x.example/", "https://user:pw@x.example/" })
		{
			await FailsAsync("Enter a web address", url);
		}

		server.Clipped = _ => Reply(Png, "application/pdf");
		await FailsAsync("not a web page");
		server.Clipped = _ => new HttpResponseMessage(HttpStatusCode.Forbidden);
		await FailsAsync("does not let this server");
		server.Clipped = _ => throw new HttpRequestException("no route");
		await FailsAsync("Could not reach");
		server.Clipped = _ => Reply(new byte[WebClipper.MaxPageBytes + 1], "text/html");
		await FailsAsync("larger than");
		Assert.Equal(HttpStatusCode.Unauthorized, (await PageAsync(server.CreateClient(), "https://x.example/")).StatusCode);
	}

	[Fact]
	public async Task An_image_is_saved_by_its_content_and_never_overwrites_a_file()
	{
		var user = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		Task<HttpResponseMessage> SaveAsync(HttpClient client, string folder = "Clips/attachments") => client.PostAsJsonAsync(
			$"/api/vaults/{vault.Id}/clip/image", new { url = "https://x.example/pic.html", folder, name = "Pic" });

		server.Clipped = _ => Reply(Png, "text/html");
		var first = (await (await SaveAsync(user)).Content.ReadFromJsonAsync<EntryStatDto>())!;
		var second = (await (await SaveAsync(user)).Content.ReadFromJsonAsync<EntryStatDto>())!;
		Assert.Equal(("Clips/attachments/Pic.png", "Clips/attachments/Pic 1.png"), (first.Path, second.Path));
		Assert.Equal(Png, await user.GetByteArrayAsync($"/api/vaults/{vault.Id}/raw?path={first.Path}"));

		server.Clipped = _ => Reply("<html>login</html>"u8.ToArray(), "image/png");
		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user)).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await SaveAsync(user, "../x")).StatusCode);

		var asked = false;
		server.Clipped = _ =>
		{
			asked = true;
			return Reply(Png, null);
		};
		Assert.Equal(HttpStatusCode.NotFound, (await SaveAsync(await server.UserClientAsync())).StatusCode);
		Assert.False(asked);
	}

	[Fact]
	public async Task The_admin_can_turn_it_off()
	{
		var admin = await server.AdminClientAsync();
		var settings = (await admin.GetFromJsonAsync<ServerSettingsDto>("/api/admin/settings"))!;
		(await admin.PutAsJsonAsync("/api/admin/settings", settings with { ClipperEnabled = false })).EnsureSuccessStatusCode();
		var response = await PageAsync(admin, "https://x.example/");
		(await admin.PutAsJsonAsync("/api/admin/settings", settings)).EnsureSuccessStatusCode();
		Assert.Contains("turned the web clipper off", await response.Content.ReadAsStringAsync());
	}

	[Theory]
	[InlineData("93.184.216.34", true)]
	[InlineData("2606:4700::1111", true)]
	[InlineData("127.0.0.1", false)]
	[InlineData("10.1.2.3", false)]
	[InlineData("172.31.0.1", false)]
	[InlineData("172.32.0.1", true)]
	[InlineData("192.168.1.1", false)]
	[InlineData("169.254.169.254", false)]
	[InlineData("100.100.1.1", false)]
	[InlineData("0.0.0.0", false)]
	[InlineData("255.255.255.255", false)]
	[InlineData("::1", false)]
	[InlineData("::", false)]
	[InlineData("::ffff:127.0.0.1", false)]
	[InlineData("::ffff:93.184.216.34", true)]
	[InlineData("::127.0.0.1", false)]
	[InlineData("fd00::1", false)]
	[InlineData("fe80::1", false)]
	[InlineData("64:ff9b::7f00:1", false)]
	[InlineData("2002:7f00:1::", false)]
	public void Only_public_addresses_count_as_public(string address, bool isPublic) =>
		Assert.Equal(isPublic, PublicWeb.IsPublic(IPAddress.Parse(address)));

	[Fact]
	public async Task The_real_connection_refuses_this_machine_under_every_name()
	{
		using var listener = new TcpListener(IPAddress.Loopback, 0);
		listener.Start();
		var port = ((IPEndPoint)listener.LocalEndpoint).Port;
		using var client = new HttpClient(PublicWeb.CreateHandler(allowPrivate: false));
		foreach (var host in new[] { "127.0.0.1", "localhost", "2130706433", "0x7f.1", "[::ffff:127.0.0.1]" })
		{
			var e = await Assert.ThrowsAnyAsync<HttpRequestException>(() => client.GetAsync($"http://{host}:{port}/"));
			Assert.True(e.InnerException is PublicWeb.BlockedException, $"{host}: {e}");
		}

		Assert.False(listener.Pending());
	}
}
