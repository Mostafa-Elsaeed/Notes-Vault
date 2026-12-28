using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Sharing;

public static class ShareEndpoints
{
	public const int UnlockAttemptsPerMinute = 10;

	private const string UnlockPolicy = "share-unlock";
	private const string TicketCookie = "notesvault.share";

	public static IServiceCollection AddSharing(this IServiceCollection services)
	{
		services.AddScoped<ShareService>();

		// Slows down password guessing. Counted per link: behind the web server every visitor has the same address.
		services.AddRateLimiter(o =>
		{
			o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
			o.AddPolicy(UnlockPolicy, http => RateLimitPartition.GetFixedWindowLimiter(
				http.Request.RouteValues["token"]?.ToString() ?? "",
				_ => new FixedWindowRateLimiterOptions { PermitLimit = UnlockAttemptsPerMinute, Window = TimeSpan.FromMinutes(1) }));
		});
		return services;
	}

	public static IEndpointRouteBuilder MapShareEndpoints(this IEndpointRouteBuilder app)
	{
		var shares = app.MapGroup("/api/vaults/{vaultId:guid}/shares").RequireAuthorization().WithTags("Public sharing");

		shares.MapGet("/", (Guid vaultId, ClaimsPrincipal user, ShareService svc, CancellationToken ct) =>
			svc.ListAsync(VaultEndpoints.UserId(user), vaultId, ct));

		shares.MapPut("/", (Guid vaultId, ShareRequest body, ClaimsPrincipal user, ShareService svc, CancellationToken ct) =>
			svc.SaveAsync(VaultEndpoints.UserId(user), vaultId, body, ct));

		shares.MapDelete("/", async (Guid vaultId, string? path, ClaimsPrincipal user, ShareService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(VaultEndpoints.UserId(user), vaultId, path, ct);
			return Results.NoContent();
		});

		// No sign-in: the token in the address is what gives access.
		var visitors = app.MapGroup("/api/public/shares/{token}").AllowAnonymous().WithTags("Public sharing");
		visitors.AddEndpointFilter(async (ctx, next) =>
		{
			// Turning a link off must work at once, so nothing on the way may keep a copy.
			ctx.HttpContext.Response.Headers.CacheControl = "no-store";
			ctx.HttpContext.Response.Headers["X-Robots-Tag"] = "noindex";
			return await next(ctx);
		});

		visitors.MapGet("/", (string token, HttpRequest request, ShareService svc, CancellationToken ct) =>
			svc.ReadAsync(token, request.Cookies[TicketCookie], ct));

		visitors.MapGet("/images/{imageId:guid}", async (string token, Guid imageId, HttpContext http, ShareService svc,
			CancellationToken ct) =>
		{
			var (bytes, path) = await svc.ReadImageAsync(token, http.Request.Cookies[TicketCookie], imageId, ct);
			return VaultEndpoints.SandboxedFile(http, bytes, path);
		});

		// What is in a shared folder.
		visitors.MapGet("/notes/{noteId:guid}", (string token, Guid noteId, HttpRequest request, ShareService svc, CancellationToken ct) =>
			svc.ReadInFolderAsync(token, request.Cookies[TicketCookie], noteId, ct));

		visitors.MapGet("/notes/{noteId:guid}/images/{imageId:guid}", async (string token, Guid noteId, Guid imageId, HttpContext http,
			ShareService svc, CancellationToken ct) =>
		{
			var (bytes, path) = await svc.ReadImageInFolderAsync(token, http.Request.Cookies[TicketCookie], noteId, imageId, ct);
			return VaultEndpoints.SandboxedFile(http, bytes, path);
		});

		visitors.MapGet("/files/{fileId:guid}", async (string token, Guid fileId, HttpContext http, ShareService svc, CancellationToken ct) =>
		{
			var (bytes, path) = await svc.ReadFileInFolderAsync(token, http.Request.Cookies[TicketCookie], fileId, ct);
			return VaultEndpoints.SandboxedFile(http, bytes, path);
		});

		visitors.MapPost("/unlock", async (string token, UnlockRequest body, HttpContext http, ShareService svc,
			IConfiguration config, CancellationToken ct) =>
		{
			if (await svc.UnlockAsync(token, body.Password, ct) is not { } ticket)
			{
				return Results.Problem("Wrong password.", statusCode: StatusCodes.Status403Forbidden);
			}

			http.Response.Cookies.Append(TicketCookie, ticket, new CookieOptions
			{
				HttpOnly = true,
				SameSite = SameSiteMode.Strict,
				Secure = http.Request.IsHttps || config.GetValue("Auth:SecureCookie", false),
				Path = $"/api/public/shares/{token}",
				MaxAge = ShareService.UnlockLifetime,
			});
			return Results.NoContent();
		}).RequireRateLimiting(UnlockPolicy);

		return app;
	}
}
