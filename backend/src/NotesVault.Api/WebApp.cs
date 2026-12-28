using System.IO.Compression;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.AspNetCore.StaticFiles;

namespace NotesVault.Api;

/// <summary>
/// Sends the web app: the plain files that Next.js made, in <c>wwwroot</c>. The folder is only there in the Docker image; in
/// development, <c>npm run dev</c> serves the app.
/// </summary>
public static class WebApp
{
	private const string SharedPages = "/s";

	public static IServiceCollection AddWebApp(this IServiceCollection services) =>
		services.AddResponseCompression(o =>
			{
				o.EnableForHttps = true;
				o.MimeTypes = [.. ResponseCompressionDefaults.MimeTypes, "image/svg+xml", "application/manifest+json"];
			})
			.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest)
			.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);

	/// <summary>Answers what no endpoint does. Has to come before the endpoints run.</summary>
	public static WebApplication UseWebApp(this WebApplication app)
	{
		app.UseResponseCompression();
		app.UseWhen(IsForWebApp, web =>
		{
			web.Use((ctx, next) =>
			{
				ctx.Request.Path = FileFor(ctx.Request.Path, app.Environment.WebRootFileProvider.Exists);
				return next(ctx);
			});
			web.UseStaticFiles(new StaticFileOptions
			{
				// Fonts and character maps of the PDF viewer have endings that are not in the list.
				ServeUnknownFileTypes = true,
				DefaultContentType = "application/octet-stream",
				OnPrepareResponse = SetCaching,
			});
			web.Run(NotFoundAsync);
		});
		return app;
	}

	private static bool IsForWebApp(HttpContext ctx) =>
		ctx.GetEndpoint() is null && !ctx.Request.Path.StartsWithSegments("/api")
		&& (HttpMethods.IsGet(ctx.Request.Method) || HttpMethods.IsHead(ctx.Request.Method));

	/// <summary>The file for an address: pages have no ending there, and all links to shared notes have the same page.</summary>
	private static PathString FileFor(PathString path, Func<string, bool> exists)
	{
		if (path == "/")
		{
			return "/index.html";
		}

		if (path.StartsWithSegments(SharedPages, out var token) && token.Value is ['/', _, ..] && token.Value.LastIndexOf('/') == 0)
		{
			return SharedPages + ".html";
		}

		var page = path.Value!.TrimEnd('/') + ".html";
		return exists(page) ? page : path;
	}

	private static bool Exists(this Microsoft.Extensions.FileProviders.IFileProvider files, string path) => files.GetFileInfo(path).Exists;

	/// <summary>The names of the built files change with their content. Everything else has to be asked for again, so that an update shows at once.</summary>
	private static void SetCaching(StaticFileResponseContext file) =>
		file.Context.Response.Headers.CacheControl = file.Context.Request.Path.StartsWithSegments("/_next/static")
			? "public, max-age=31536000, immutable"
			: "no-cache";

	private static async Task NotFoundAsync(HttpContext ctx)
	{
		ctx.Response.StatusCode = StatusCodes.Status404NotFound;
		var page = ctx.RequestServices.GetRequiredService<IWebHostEnvironment>().WebRootFileProvider.GetFileInfo("/404.html");
		if (page.Exists && ctx.Request.GetTypedHeaders().Accept.Any(a => a.MediaType == "text/html"))
		{
			ctx.Response.ContentType = "text/html";
			await ctx.Response.SendFileAsync(page, ctx.RequestAborted);
		}
	}
}
