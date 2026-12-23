namespace NotesVault.Api.Vaults;

public enum VaultError
{
	BadRequest,
	NotFound,
	Conflict,
}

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
