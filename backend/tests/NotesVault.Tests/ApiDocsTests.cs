using System.Net;
using System.Text.Json;

namespace NotesVault.Tests;

public class ApiDocsTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private readonly HttpClient _visitor = server.CreateClient();

	[Fact]
	public async Task The_OpenAPI_document_describes_the_API()
	{
		var response = await _visitor.GetAsync(NotesVault.Api.ApiDocs.DocumentPath);

		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
		using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		Assert.Equal("Quanta API", doc.RootElement.GetProperty("info").GetProperty("title").GetString());
		// A well-known route is in the document, so it really reflects the app's endpoints.
		Assert.True(doc.RootElement.GetProperty("paths").TryGetProperty("/api/vaults", out _));
	}

	[Fact]
	public async Task The_Swagger_UI_is_served_from_the_app_itself()
	{
		var page = await _visitor.GetAsync(NotesVault.Api.ApiDocs.UiPath + "/index.html");
		Assert.Equal(HttpStatusCode.OK, page.StatusCode);

		// The scripts come from the server, not a CDN, so the docs work without internet.
		var script = await _visitor.GetAsync(NotesVault.Api.ApiDocs.UiPath + "/swagger-ui-bundle.js");
		Assert.Equal(HttpStatusCode.OK, script.StatusCode);
	}

	[Fact]
	public async Task The_docs_are_hidden_when_turned_off()
	{
		using var off = new ApiFactory();
		off.Settings["ApiDocs:Enabled"] = "false";
		var visitor = off.CreateClient();

		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(NotesVault.Api.ApiDocs.DocumentPath)).StatusCode);
		Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(NotesVault.Api.ApiDocs.UiPath + "/index.html")).StatusCode);
	}
}
