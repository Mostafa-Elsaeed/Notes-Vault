using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Demo;
using NotesVault.Api.Quotas;
using NotesVault.Data;

namespace NotesVault.Api.Auth;

public static class AuthSetup
{
	public static IServiceCollection AddNotesAuth(this IServiceCollection services)
	{
		services.AddAuthorizationBuilder()
			.AddPolicy(Roles.AdminPolicy, p => p.RequireRole(Roles.Admin));
		services.AddIdentityApiEndpoints<AppUser>(o =>
			{
				o.User.RequireUniqueEmail = true;
				o.Password.RequiredLength = 8;
				o.Lockout.MaxFailedAccessAttempts = 10;
			})
			.AddRoles<IdentityRole<Guid>>()
			.AddEntityFrameworkStores<NotesDbContext>()
			.AddClaimsPrincipalFactory<DemoClaims>();

		// Sessions are re-checked against the database every minute, so disabling or deleting a user,
		// or changing their password, ends their open sessions quickly.
		services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.FromMinutes(1));

		services.ConfigureApplicationCookie(o =>
		{
			o.Cookie.Name = "notesvault.auth";
			o.Cookie.HttpOnly = true;
			// Strict keeps other sites from making authenticated requests with the cookie (CSRF).
			o.Cookie.SameSite = SameSiteMode.Strict;
			o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
			o.ExpireTimeSpan = TimeSpan.FromDays(14);
			o.SlidingExpiration = true;
			// This is an API: answer with status codes instead of redirecting to a login page.
			o.Events.OnRedirectToLogin = ctx =>
			{
				ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
				return Task.CompletedTask;
			};
			o.Events.OnRedirectToAccessDenied = ctx =>
			{
				ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
				return Task.CompletedTask;
			};
		});

		// "SameAsRequest" also knows about most proxies: see BrowserSafety. Auth__SecureCookie=true forces it.
		services.AddOptions<CookieAuthenticationOptions>(IdentityConstants.ApplicationScheme)
			.Configure<IConfiguration>((o, config) =>
			{
				if (config.GetValue("Auth:SecureCookie", false))
				{
					o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
				}
			});

		services.AddAuthLimit();
		return services;
	}

	public static IEndpointRouteBuilder MapNotesAuth(this WebApplication app)
	{
		var auth = app.MapGroup("/api/auth").WithTags("Auth").OnlySmallRequests().RequireRateLimiting(RateLimits.AuthPolicy);

		// Sign-ups are closed until the admin account exists, and after that whenever the admin turns them off
		// (Auth__AllowRegistration gives the default).
		auth.AddEndpointFilter(async (ctx, next) =>
		{
			var http = ctx.HttpContext;
			if (http.Request.Path.Value?.EndsWith("/register", StringComparison.OrdinalIgnoreCase) == true)
			{
				if (http.RequestServices.GetRequiredService<SetupState>().NeedsSetup)
				{
					return Results.Problem(SetupState.NotReady, statusCode: StatusCodes.Status403Forbidden);
				}

				var settings = await http.RequestServices.GetRequiredService<ServerSettingsService>().GetAsync(http.RequestAborted);
				if (!settings.AllowRegistration)
				{
					return Results.Problem("Registration is disabled on this server.", statusCode: StatusCodes.Status403Forbidden);
				}
			}

			return await next(ctx);
		});

		// /register, /login (?useCookies=true), /refresh, /manage/info, ...
		auth.MapIdentityApi<AppUser>();

		auth.MapGet("/me", async (ClaimsPrincipal principal, UserManager<AppUser> users, TimeProvider time,
			ServerSettingsService settings, CancellationToken ct) =>
		{
			var user = await users.GetUserAsync(principal);
			if (user is null)
			{
				return Results.Unauthorized();
			}

			// Shown to the admin as "last seen"; written at most every 5 minutes.
			var now = time.GetUtcNow().UtcDateTime;
			if (user.LastSeenAt is null || now - user.LastSeenAt > TimeSpan.FromMinutes(5))
			{
				user.LastSeenAt = now;
				await users.UpdateAsync(user);
			}

			return Results.Ok(new
			{
				id = user.Id,
				email = user.Email,
				isAdmin = await users.IsInRoleAsync(user, Roles.Admin),
				features = (await settings.GetFeaturesAsync(ct)).For(user),
				demoUntil = user.DemoUntil,
			});
		}).RequireAuthorization();

		// How much the signed-in user stores, their limit (0 = no limit) and the size of each of their vaults, for the side panel.
		auth.MapGet("/storage", async (ClaimsPrincipal principal, NotesDbContext db, IConfiguration config, CancellationToken ct) =>
		{
			var userId = principal.UserId();
			var vaults = await db.Vaults.AsNoTracking().Where(v => v.OwnerId == userId)
				.Select(v => new { id = v.Id, bytes = v.Entries.Sum(e => (long?)e.Size) ?? 0 }).ToListAsync(ct);
			return Results.Ok(new
			{
				usedBytes = vaults.Sum(v => v.bytes),
				limitBytes = Math.Max(0, await StorageQuota.LimitAsync(db, config, userId, ct)),
				vaults,
			});
		}).RequireAuthorization();

		auth.MapPost("/logout", async (SignInManager<AppUser> signIn) =>
		{
			await signIn.SignOutAsync();
			return Results.NoContent();
		}).RequireAuthorization();

		auth.MapGet("/options", async (ServerSettingsService settings, SetupState setup, CancellationToken ct) =>
		{
			var needsSetup = setup.NeedsSetup;
			return Results.Ok(new
			{
				allowRegistration = !needsSetup && (await settings.GetAsync(ct)).AllowRegistration,
				needsSetup,
				demo = !needsSetup && await settings.IsOnAsync(Features.Demo, ct),
			});
		});

		return app;
	}
}
