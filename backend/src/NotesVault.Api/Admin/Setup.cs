using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Admin;

public static class Roles
{
	public const string Admin = "Admin";
	public const string AdminPolicy = "Admin";
}

/// <summary>
/// First-run setup. While the server has no admin, a one-time setup token is generated at startup and written
/// to the log. Whoever can read the server's logs can use it, once, to create the admin account (or to make an
/// existing account admin). Sign-ups stay closed until that is done, so nobody else can claim the server first.
/// </summary>
public class SetupState
{
	/// <summary>What everyone is told until then.</summary>
	public const string NotReady = "This server is not set up yet. Create the admin account first.";

	private readonly Lock _gate = new();
	private string? _token;

	public SemaphoreSlim Mutex { get; } = new(1, 1);

	/// <summary>The current token; only ever shown in the server log.</summary>
	public string? Token
	{
		get { lock (_gate) return _token; }
	}

	public bool NeedsSetup
	{
		get { lock (_gate) return _token is not null; }
	}

	public string NewToken()
	{
		lock (_gate)
		{
			_token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24))
				.Replace('+', 'A').Replace('/', 'B').TrimEnd('=');
			return _token;
		}
	}

	public bool Matches(string? candidate)
	{
		lock (_gate)
		{
			return _token is not null && candidate is not null
				&& CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(_token), Encoding.UTF8.GetBytes(candidate.Trim()));
		}
	}

	public void Complete()
	{
		lock (_gate) _token = null;
	}
}

public record SetupRequest(string? Token, string? Email, string? Password);

public static class SetupStartup
{
	/// <summary>Creates the Admin role and, if no admin exists yet, prints a setup token to the log.</summary>
	public static async Task InitializeSetupAsync(this WebApplication app)
	{
		await using var scope = app.Services.CreateAsyncScope();
		var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
		if (!await roles.RoleExistsAsync(Roles.Admin))
		{
			await roles.CreateAsync(new IdentityRole<Guid>(Roles.Admin));
		}

		var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
		if ((await users.GetUsersInRoleAsync(Roles.Admin)).Count > 0)
		{
			return;
		}

		var token = app.Services.GetRequiredService<SetupState>().NewToken();
		var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("NotesVault.Setup");
		logger.LogWarning(
			"""

			==================================================================
			 Quanta has no admin account yet.
			 Open the app in your browser and enter this setup token:

			     {SetupToken}

			 The token works once and changes every time the server restarts.
			==================================================================
			""", token);
	}

	public static IEndpointRouteBuilder MapSetup(this IEndpointRouteBuilder app)
	{
		var setup = app.MapGroup("/api/setup").WithTags("Setup").OnlySmallRequests();

		setup.MapGet("/", (SetupState state) => Results.Ok(new { needsSetup = state.NeedsSetup }));

		// Creates the admin account, or makes an existing account admin when its email and password are given.
		setup.MapPost("/", async (SetupRequest body, SetupState state, UserManager<AppUser> users,
			SignInManager<AppUser> signIn, ILoggerFactory loggers) =>
		{
			await state.Mutex.WaitAsync();
			try
			{
				if (!state.NeedsSetup)
				{
					return Results.Problem("This server already has an admin.", statusCode: StatusCodes.Status409Conflict);
				}

				if (!state.Matches(body.Token))
				{
					return Results.Problem("The setup token is not correct. Copy it from the server's log.",
						statusCode: StatusCodes.Status403Forbidden);
				}

				var email = body.Email?.Trim() ?? "";
				var password = body.Password ?? "";
				var user = await users.FindByEmailAsync(email);
				if (user is not null)
				{
					if (!await users.CheckPasswordAsync(user, password))
					{
						return Results.Problem("An account with this email exists; enter its password to make it the admin.",
							statusCode: StatusCodes.Status400BadRequest);
					}
				}
				else
				{
					user = new AppUser { UserName = email, Email = email };
					var created = await users.CreateAsync(user, password);
					if (!created.Succeeded)
					{
						return Results.ValidationProblem(created.Errors
							.GroupBy(e => e.Code)
							.ToDictionary(g => g.Key, g => g.Select(e => e.Description).ToArray()));
					}
				}

				var added = await users.AddToRoleAsync(user, Roles.Admin);
				if (!added.Succeeded)
				{
					return Results.Problem(string.Join(" ", added.Errors.Select(e => e.Description)));
				}

				state.Complete();
				loggers.CreateLogger("NotesVault.Setup").LogInformation("Admin account set up for {Email}", email);
				await signIn.SignInAsync(user, isPersistent: true);
				return Results.NoContent();
			}
			finally
			{
				state.Mutex.Release();
			}
		});

		return app;
	}

	/// <summary>Number of users holding the Admin role.</summary>
	public static Task<int> CountAdminsAsync(this NotesDbContext db, CancellationToken ct = default) =>
		(from ur in db.UserRoles
			join r in db.Roles on ur.RoleId equals r.Id
			where r.Name == Roles.Admin
			select ur.UserId).CountAsync(ct);
}
