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

	/// <summary>The limit on the sign-in endpoints (register, login, refresh, ...), which anyone may call.</summary>
	public const string AuthPolicy = "auth";

	// Registration is rare, so the whole server is kept to a few a minute: this caps mass account creation
	// without needing to trust a forwarded address. Sign-in is counted per caller when the proxy gives a real
	// address (so one address cannot spray passwords across many accounts), and all together otherwise.
	// The numbers can be raised for a busy server with Auth:RegistrationsPerMinute and the like.
	private const int RegistrationsPerMinute = 20;
	private const int SignInsPerMinutePerCaller = 30;
	private const int AuthCallsPerMinutePerUser = 120;

	/// <summary>
	/// Rate-limits the sign-in endpoints. Signed-in calls are counted per user; registration is counted for the
	/// whole server; other anonymous calls are counted per caller address when the proxy passes one.
	/// </summary>
	public static IServiceCollection AddAuthLimit(this IServiceCollection services) =>
		services.Configure<RateLimiterOptions>(o => o.AddPolicy(AuthPolicy, http =>
		{
			var config = http.RequestServices.GetRequiredService<IConfiguration>();
			RateLimitPartition<string> Per(string key, string setting, int fallback) => RateLimitPartition.GetFixedWindowLimiter(
				key, _ => new FixedWindowRateLimiterOptions
				{
					PermitLimit = config.GetValue($"Auth:{setting}", fallback),
					Window = TimeSpan.FromMinutes(1),
				});

			if (http.User.FindFirstValue(ClaimTypes.NameIdentifier) is { } userId)
			{
				return Per("auth-user:" + userId, "CallsPerMinutePerUser", AuthCallsPerMinutePerUser);
			}

			if (http.Request.Path.Value?.EndsWith("/register", StringComparison.OrdinalIgnoreCase) == true)
			{
				return Per("auth-register", "RegistrationsPerMinute", RegistrationsPerMinute);
			}

			return Per("auth-caller:" + CallerKey(http), "SignInsPerMinutePerCaller", SignInsPerMinutePerCaller);
		}));

	/// <summary>
	/// The caller's address as the proxy reports it. Behind a proxy the socket address is the proxy's, so a
	/// forwarded header is used when present; it is only as trustworthy as the proxy in front, which must be the
	/// only way in. Without one, everyone shares the key and the limit is for the whole server.
	/// </summary>
	private static string CallerKey(HttpContext http)
	{
		if (http.Request.Headers["CF-Connecting-IP"].ToString() is { Length: > 0 } cloudflare)
		{
			return cloudflare;
		}

		var forwarded = http.Request.Headers["X-Forwarded-For"].ToString();
		if (forwarded.Length > 0)
		{
			return forwarded.Split(',')[0].Trim();
		}

		return http.Connection.RemoteIpAddress?.ToString() ?? "all";
	}
}
