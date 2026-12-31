using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace NotesVault.Api;

public static class RateLimits
{
	/// <summary>
	/// A named limit of requests per minute, counted apart for each key: by default for each signed-in user.
	/// An address is no key: behind the web server every visitor has the same one.
	/// </summary>
	public static IServiceCollection AddPerMinuteLimit(this IServiceCollection services, string policy, int limit, Func<HttpContext, string?>? key = null)
	{
		key ??= http => http.User.FindFirstValue(ClaimTypes.NameIdentifier);
		return services.Configure<RateLimiterOptions>(o => o.AddPolicy(policy, http => RateLimitPartition.GetFixedWindowLimiter(
			key(http) ?? "",
			_ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) })));
	}

	/// <summary>For what everybody may call, such as signing in: without this, a stranger could send as much as the largest attachment.</summary>
	public static TBuilder OnlySmallRequests<TBuilder>(this TBuilder endpoints) where TBuilder : IEndpointConventionBuilder =>
		endpoints.WithMetadata(new RequestSizeLimitAttribute(64 * 1024));
}
