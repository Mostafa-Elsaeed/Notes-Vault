using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using NotesVault.Data;

namespace NotesVault.Api.Auth;

public static class AuthSetup
{
	public static IServiceCollection AddNotesAuth(this IServiceCollection services)
	{
		services.AddAuthorization();
		services.AddIdentityApiEndpoints<AppUser>(o =>
			{
				o.User.RequireUniqueEmail = true;
				o.Password.RequiredLength = 8;
				o.Lockout.MaxFailedAccessAttempts = 10;
			})
			.AddEntityFrameworkStores<NotesDbContext>();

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

		// Behind an HTTPS reverse proxy the API only sees plain HTTP from the Next.js server,
		// so "SameAsRequest" never marks the cookie Secure. Auth__SecureCookie=true forces it.
		services.AddOptions<CookieAuthenticationOptions>(IdentityConstants.ApplicationScheme)
			.Configure<IConfiguration>((o, config) =>
			{
				if (config.GetValue("Auth:SecureCookie", false))
				{
					o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
				}
			});

		return services;
	}

	public static IEndpointRouteBuilder MapNotesAuth(this WebApplication app)
	{
		var auth = app.MapGroup("/api/auth").WithTags("Auth");

		// Registration can be closed after the first accounts exist: Auth__AllowRegistration=false
		auth.AddEndpointFilter(async (ctx, next) =>
		{
			var http = ctx.HttpContext;
			if (http.Request.Path.Value?.EndsWith("/register", StringComparison.OrdinalIgnoreCase) == true
				&& !app.Configuration.GetValue("Auth:AllowRegistration", true))
			{
				return Results.Problem("Registration is disabled on this server.", statusCode: StatusCodes.Status403Forbidden);
			}

			return await next(ctx);
		});

		// /register, /login (?useCookies=true), /refresh, /manage/info, ...
		auth.MapIdentityApi<AppUser>();

		auth.MapGet("/me", (ClaimsPrincipal user) => Results.Ok(new
		{
			id = user.FindFirstValue(ClaimTypes.NameIdentifier),
			email = user.FindFirstValue(ClaimTypes.Email) ?? user.Identity?.Name,
		})).RequireAuthorization();

		auth.MapPost("/logout", async (SignInManager<AppUser> signIn) =>
		{
			await signIn.SignOutAsync();
			return Results.NoContent();
		}).RequireAuthorization();

		auth.MapGet("/options", (IConfiguration config) => Results.Ok(new
		{
			allowRegistration = config.GetValue("Auth:AllowRegistration", true),
		}));

		return app;
	}
}
