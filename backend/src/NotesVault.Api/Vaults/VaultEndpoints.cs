using System.Security.Claims;
using Microsoft.AspNetCore.StaticFiles;
using NotesVault.Api.Admin;

namespace NotesVault.Api.Vaults;

public static class VaultEndpoints
{
	public const long MaxUploadBytes = 50 * 1024 * 1024;

	private static readonly FileExtensionContentTypeProvider ContentTypes = new();

	public static IEndpointRouteBuilder MapVaultEndpoints(this IEndpointRouteBuilder app)
	{
		var vaults = app.MapGroup("/api/vaults").RequireAuthorization().WithTags("Vaults");

		vaults.MapGet("/", (ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.ListVaultsAsync(user.UserId(), ct));

		vaults.MapPost("/", async (VaultNameRequest body, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
		{
			var vault = await svc.CreateVaultAsync(user.UserId(), body.Name, ct);
			return Results.Created($"/api/vaults/{vault.Id}", vault);
		});

		vaults.MapGet("/export", async (Guid[]? vaultId, ClaimsPrincipal user, VaultExport export, TimeProvider time, CancellationToken ct) =>
		{
			// Before the first byte is sent, so that a wrong id still gets an answer of its own.
			var chosen = await export.ChooseAsync(user.UserId(), vaultId ?? [], ct);
			var name = chosen.Count != 1 || vaultId is not { Length: > 0 } ? "Quanta" : VaultExport.FolderName(chosen[0].Name, []);
			return Results.Stream(output => export.WriteAsync(chosen, output, ct), "application/zip", $"{name} {time.GetUtcNow():yyyy-MM-dd}.zip");
		}).RequireFeature(Features.Export);

		vaults.MapPut("/order", (VaultOrderRequest body, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.ArrangeVaultsAsync(user.UserId(), body.Ids ?? [], ct));

		vaults.MapPatch("/{vaultId:guid}", (Guid vaultId, VaultNameRequest body, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) => svc.RenameVaultAsync(user.UserId(), vaultId, body.Name, ct));

		vaults.MapDelete("/{vaultId:guid}", async (Guid vaultId, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
		{
			await svc.DeleteVaultAsync(user.UserId(), vaultId, ct);
			return Results.NoContent();
		});

		// ---- entries (Obsidian's Vault / DataAdapter operations) ----
		var vault = vaults.MapGroup("/{vaultId:guid}");

		vault.MapGet("/entries", (Guid vaultId, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.ListEntriesAsync(user.UserId(), vaultId, ct));

		vault.MapGet("/files", (Guid vaultId, string? path, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.ReadTextAsync(user.UserId(), vaultId, path, ct));

		vault.MapPut("/files", (Guid vaultId, WriteFileRequest body, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) => svc.WriteTextAsync(user.UserId(), vaultId, body.Path, body.Content, body.ExpectedVersion, ct,
				body.KeepRevision, body.Modified));

		vault.MapGet("/raw", async (Guid vaultId, string? path, HttpContext http, VaultService svc, CancellationToken ct) =>
		{
			var (bytes, filePath) = await svc.ReadBinaryAsync(http.User.UserId(), vaultId, path, ct);
			return SandboxedFile(http, bytes, filePath);
		});

		vault.MapPut("/raw", async (Guid vaultId, string? path, int? expectedVersion, long? modified, HttpRequest request, VaultService svc, CancellationToken ct) =>
		{
			if (request.ContentLength > MaxUploadBytes)
			{
				return Results.Problem($"Files larger than {MaxUploadBytes / 1024 / 1024} MB are not accepted.",
					statusCode: StatusCodes.Status413PayloadTooLarge);
			}

			using var buffer = new MemoryStream();
			await request.Body.CopyToAsync(buffer, ct);
			if (buffer.Length > MaxUploadBytes)
			{
				return Results.Problem($"Files larger than {MaxUploadBytes / 1024 / 1024} MB are not accepted.",
					statusCode: StatusCodes.Status413PayloadTooLarge);
			}

			return Results.Ok(await svc.WriteBinaryAsync(request.HttpContext.User.UserId(), vaultId, path, buffer.ToArray(), ct, expectedVersion, modified));
		});

		vault.MapPost("/folders", (Guid vaultId, FolderRequest body, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) => svc.CreateFolderAsync(user.UserId(), vaultId, body.Path, ct));

		vault.MapPost("/rename", (Guid vaultId, RenameRequest body, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) => svc.RenameAsync(user.UserId(), vaultId, body.From, body.To, ct));

		vault.MapDelete("/entries", async (Guid vaultId, string? path, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) =>
		{
			await svc.DeleteAsync(user.UserId(), vaultId, path, ct);
			return Results.NoContent();
		});

		vault.MapPost("/entries/bring-back", async (Guid vaultId, PathRequest body, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
		{
			await svc.BringBackAsync(user.UserId(), vaultId, body.Path, ct);
			return Results.NoContent();
		});

		vault.MapGet("/revisions", (Guid vaultId, string? path, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.ListRevisionsAsync(user.UserId(), vaultId, path, ct)).RequireFeature(Features.History);

		vault.MapGet("/revisions/{revisionId:guid}", (Guid vaultId, Guid revisionId, ClaimsPrincipal user, VaultService svc,
			CancellationToken ct) => svc.GetRevisionAsync(user.UserId(), vaultId, revisionId, ct)).RequireFeature(Features.History);

		vault.MapGet("/search", (Guid vaultId, string? q, ClaimsPrincipal user, VaultService svc, CancellationToken ct) =>
			svc.SearchAsync(user.UserId(), vaultId, q, ct));

		return app;
	}

	/// <summary>Serves a file from a vault. It comes from the app's own origin, so it must never run scripts (e.g. .html, .svg).</summary>
	public static IResult SandboxedFile(HttpContext http, byte[] bytes, string path)
	{
		if (!ContentTypes.TryGetContentType(path, out var contentType))
		{
			contentType = "application/octet-stream";
		}

		http.Response.Headers.ContentSecurityPolicy = "sandbox allow-popups allow-popups-to-escape-sandbox; "
			+ "default-src 'none'; img-src 'self' data:; font-src data:; style-src 'unsafe-inline'";
		http.Response.Headers.XContentTypeOptions = "nosniff";
		return Results.Bytes(bytes, contentType, enableRangeProcessing: true); // players ask for parts of a recording
	}
}
