using Microsoft.AspNetCore.Diagnostics;
using NotesVault.Api.Vaults;

namespace NotesVault.Api;

/// <summary>Turns expected domain errors into RFC 7807 problem responses.</summary>
public class VaultExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
	public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
	{
		if (exception is not VaultException vaultError)
		{
			return false;
		}

		http.Response.StatusCode = vaultError.StatusCode;
		return await problems.TryWriteAsync(new ProblemDetailsContext
		{
			HttpContext = http,
			Exception = exception,
			ProblemDetails =
			{
				Status = vaultError.StatusCode,
				Title = vaultError.Error.ToString(),
				Detail = vaultError.Message,
			},
		});
	}
}
