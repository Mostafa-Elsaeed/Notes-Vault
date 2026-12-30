using System.Security.Claims;
using ModelContextProtocol;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Mcp;

/// <summary>What all tools for AI apps need.</summary>
public static class McpTool
{
	public const string ReasonHelp = "One sentence that tells the user why, shown with the suggestion.";

	public static Guid UserId(ClaimsPrincipal user) => VaultEndpoints.UserId(user);

	public static Guid VaultId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(McpKeyHandler.VaultClaim)!);

	public static Guid KeyId(ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(McpKeyHandler.KeyClaim)!);

	/// <summary>Only messages of an McpException reach the app.</summary>
	public static async Task<string> RunAsync(Func<Task<string>> action)
	{
		try
		{
			return await action();
		}
		catch (VaultException e)
		{
			throw new McpException(e.Message);
		}
	}
}
