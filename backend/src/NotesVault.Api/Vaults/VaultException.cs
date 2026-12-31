namespace NotesVault.Api.Vaults;

public enum VaultError
{
	BadRequest,
	NotFound,
	Conflict,
}

/// <summary>Somebody wrote a file while a sync was looking at it, so the sync has to look again.</summary>
public class ChangedDuringSyncException(string path) : VaultException(VaultError.Conflict, $"'{path}' was changed during the sync. The next sync goes on from there.");

public class VaultException(VaultError error, string message) : Exception(message)
{
	public VaultError Error { get; } = error;

	public int StatusCode => Error switch
	{
		VaultError.NotFound => StatusCodes.Status404NotFound,
		VaultError.Conflict => StatusCodes.Status409Conflict,
		_ => StatusCodes.Status400BadRequest,
	};
}
