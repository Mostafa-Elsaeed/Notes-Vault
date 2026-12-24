using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Clipper;

public static class ClipperEndpoints
{
	/// <summary>A page and each of its images count as one.</summary>
	public const int DownloadsPerMinute = 200;

	/// <summary>Each of these can be hundreds of downloads.</summary>
	public const int WholePagesPerMinute = 20;

	private const string RatePolicy = "clipper";
	private const string PageRatePolicy = "clipper-pages";

	public static IServiceCollection AddWebClipper(this IServiceCollection services)
	{
		services.AddHttpClient(WebClipper.HttpClientName)
			.ConfigurePrimaryHttpMessageHandler(s =>
				PublicWeb.CreateHandler(s.GetRequiredService<IConfiguration>().GetValue("Clipper:AllowPrivateAddresses", false)));
		services.AddScoped<WebClipper>();
		services.Configure<RateLimiterOptions>(o =>
		{
			foreach (var (policy, limit) in new[] { (RatePolicy, DownloadsPerMinute), (PageRatePolicy, WholePagesPerMinute) })
			{
				o.AddPolicy(policy, http => RateLimitPartition.GetFixedWindowLimiter(
					http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "",
					_ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) }));
			}
		});
		return services;
	}

	public static IEndpointRouteBuilder MapWebClipper(this IEndpointRouteBuilder app)
	{
		var clip = app.MapGroup("/api").RequireAuthorization().WithTags("Web clipper");

		clip.MapPost("/clip/page", (ClipPageRequest body, WebClipper clipper, CancellationToken ct) => clipper.GetPageAsync(body.Url, ct))
			.RequireRateLimiting(RatePolicy);

		clip.MapPost("/vaults/{vaultId:guid}/clip/image", (Guid vaultId, ClipImageRequest body, ClaimsPrincipal user, WebClipper clipper,
			CancellationToken ct) => clipper.SaveImageAsync(VaultEndpoints.UserId(user), vaultId, body, ct)).RequireRateLimiting(RatePolicy);

		clip.MapPost("/clip/live", (LivePageRequest body, WebClipper clipper, CancellationToken ct) => clipper.GetLivePageAsync(body, ct))
			.RequireRateLimiting(PageRatePolicy);

		clip.MapPost("/vaults/{vaultId:guid}/clip/saved-page", (Guid vaultId, SavePageRequest body, ClaimsPrincipal user, WebClipper clipper,
			CancellationToken ct) => clipper.SavePageAsync(VaultEndpoints.UserId(user), vaultId, body, ct)).RequireRateLimiting(PageRatePolicy);

		clip.MapPost("/vaults/{vaultId:guid}/clip/saved-page/update", (Guid vaultId, UpdatePageRequest body, ClaimsPrincipal user,
			WebClipper clipper, CancellationToken ct) => clipper.UpdatePageAsync(VaultEndpoints.UserId(user), vaultId, body.Path, ct))
			.RequireRateLimiting(PageRatePolicy);

		return app;
	}
}
