using System.Security.Claims;

namespace NotesVault.Api;

public static class SignedIn
{
	/// <summary>Whose data a request may see. Every lookup starts from this.</summary>
	public static Guid UserId(this ClaimsPrincipal user) =>
		Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)
			?? throw new InvalidOperationException("Authenticated user has no id claim."));
}
