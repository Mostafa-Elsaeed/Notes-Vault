using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Demo;

/// <summary>
/// What a demo account may do. Anyone can get one, so it stays away from what costs money or computing time, reaches other
/// servers, or publishes something: see <see cref="Feature.InDemo"/>.
/// </summary>
public static class DemoAccess
{
	internal const string Claim = "demo";

	public static bool IsDemo(this ClaimsPrincipal user) => user.HasClaim(c => c.Type == Claim);

	/// <summary>Answers 403 to demo accounts.</summary>
	public static TBuilder NotInDemo<TBuilder>(this TBuilder builder) where TBuilder : IEndpointConventionBuilder =>
		builder.AddEndpointFilter(async (ctx, next) => ctx.HttpContext.User.IsDemo()
			? Results.Problem("This does not work in the demo. Create an account to use it.", statusCode: StatusCodes.Status403Forbidden)
			: await next(ctx));

	/// <summary>The features as this account sees them.</summary>
	public static Dictionary<string, bool> For(this Dictionary<string, bool> features, AppUser user) =>
		user.DemoUntil is null ? features : Features.All.ToDictionary(f => f.Id, f => f.InDemo && features[f.Id]);
}

/// <summary>Writes into the session that it belongs to a demo account, so that nobody has to ask the database each time.</summary>
public class DemoClaims(UserManager<AppUser> users, RoleManager<IdentityRole<Guid>> roles, IOptions<IdentityOptions> options)
	: UserClaimsPrincipalFactory<AppUser, IdentityRole<Guid>>(users, roles, options)
{
	protected override async Task<ClaimsIdentity> GenerateClaimsAsync(AppUser user)
	{
		var identity = await base.GenerateClaimsAsync(user);
		if (user.DemoUntil is not null)
		{
			identity.AddClaim(new Claim(DemoAccess.Claim, "true"));
		}

		return identity;
	}
}
