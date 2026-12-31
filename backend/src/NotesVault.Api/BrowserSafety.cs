using Microsoft.Extensions.Primitives;

namespace NotesVault.Api;

/// <summary>What browsers have to know to keep an account safe, on every server without a setting for it.</summary>
public static class BrowserSafety
{
	private const string SharedPages = "/s";

	/// <summary>Has to come first, so that it counts for every answer.</summary>
	public static IApplicationBuilder UseBrowserSafety(this IApplicationBuilder app) =>
		app.Use((ctx, next) =>
		{
			// Behind a proxy, requests come as plain HTTP. The sign-in cookie is only marked for HTTPS when it is known that the browser uses it.
			if (!ctx.Request.IsHttps && CameWithHttps(ctx.Request))
			{
				ctx.Request.Scheme = Uri.UriSchemeHttps;
			}

			ctx.Response.Headers.XContentTypeOptions = "nosniff";
			// Another site could lay the app under its own buttons. Shared notes have nothing to press, and may be shown elsewhere.
			if (!ctx.Request.Path.StartsWithSegments(SharedPages))
			{
				ctx.Response.Headers.XFrameOptions = "SAMEORIGIN";
			}

			return next(ctx);
		});

	/// <summary>Whoever makes this up only gets a stricter cookie. Not every proxy sends its header, but browsers say where they are.</summary>
	private static bool CameWithHttps(HttpRequest request) =>
		request.Headers["X-Forwarded-Proto"].ToString().Split(',')[0].Trim().Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
		|| IsOwnHttps(request.Headers.Origin, request.Host) || IsOwnHttps(request.Headers.Referer, request.Host);

	private static bool IsOwnHttps(StringValues address, HostString host) =>
		Uri.TryCreate(address.ToString(), UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
		&& uri.Authority.Equals(host.Value, StringComparison.OrdinalIgnoreCase);
}
