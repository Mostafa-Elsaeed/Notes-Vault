using Microsoft.AspNetCore.Identity;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Admin;

public static class IdentityResults
{
	/// <summary>Turns what Identity refuses, such as a weak password, into a message for the user.</summary>
	public static void ThrowIfFailed(this IdentityResult result)
	{
		if (!result.Succeeded)
		{
			throw new VaultException(VaultError.BadRequest, string.Join(" ", result.Errors.Select(e => e.Description)));
		}
	}
}
