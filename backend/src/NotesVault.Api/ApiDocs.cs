using Microsoft.OpenApi;

namespace NotesVault.Api;

/// <summary>
/// Serves an OpenAPI description of the HTTP API and a Swagger UI to browse it. The UI ships its own files, so it works without
/// internet. Both live under <c>/api</c> so the web app's catch-all never answers them. Turned on by default; set
/// <c>ApiDocs__Enabled=false</c> to hide them (for example on a public instance).
/// </summary>
public static class ApiDocs
{
	/// <summary>The OpenAPI document, served as JSON.</summary>
	public const string DocumentPath = "/api/openapi/v1.json";

	/// <summary>Where the Swagger UI is shown.</summary>
	public const string UiPath = "api/docs";

	private const string CookieName = "notesvault.auth";

	public static bool IsEnabled(this IConfiguration config) => config.GetValue("ApiDocs:Enabled", true);

	public static IServiceCollection AddApiDocs(this IServiceCollection services, IConfiguration config)
	{
		if (!config.IsEnabled())
		{
			return services;
		}

		services.AddOpenApi("v1", o => o.AddDocumentTransformer((document, _, _) =>
		{
			document.Info = new OpenApiInfo
			{
				Title = "Quanta API",
				Version = "v1",
				Description =
					"HTTP API of the Quanta knowledge base. Most routes need a signed-in session: call "
					+ "`POST /api/auth/login` in a browser on this site and the `notesvault.auth` cookie is sent with every "
					+ "later request, so \"Try it out\" works here. A resource that belongs to another user answers 404, never 403.",
			};

			// Document the session cookie so the UI shows how requests are authorised.
			document.Components ??= new OpenApiComponents();
			document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
			document.Components.SecuritySchemes[CookieName] = new OpenApiSecurityScheme
			{
				Type = SecuritySchemeType.ApiKey,
				In = ParameterLocation.Cookie,
				Name = CookieName,
				Description = "Session cookie set by POST /api/auth/login. The browser sends it automatically.",
			};
			return Task.CompletedTask;
		}));

		return services;
	}

	/// <summary>Maps the OpenAPI document endpoint. Call before the web app's catch-all.</summary>
	public static IEndpointRouteBuilder MapApiDocs(this IEndpointRouteBuilder app, IConfiguration config)
	{
		if (config.IsEnabled())
		{
			app.MapOpenApi(DocumentPath);
		}

		return app;
	}

	/// <summary>Adds the Swagger UI middleware.</summary>
	public static WebApplication UseApiDocs(this WebApplication app)
	{
		if (app.Configuration.IsEnabled())
		{
			app.UseSwaggerUI(o =>
			{
				o.SwaggerEndpoint(DocumentPath, "Quanta API v1");
				o.RoutePrefix = UiPath;
				o.DocumentTitle = "Quanta API";
			});
		}

		return app;
	}
}
