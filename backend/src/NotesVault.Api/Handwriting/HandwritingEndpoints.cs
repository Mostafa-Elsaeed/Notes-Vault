using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Handwriting;

public static class HandwritingEndpoints
{
	public const int ReadsPerMinute = 40;

	private const string ReadPolicy = "handwriting-read";
	private const int MaxPictureBytes = 4 * 1024 * 1024;

	public static IServiceCollection AddHandwriting(this IServiceCollection services)
	{
		services.AddScoped<HandwritingService>();
		services.AddSingleton<HandwritingReads>();
		// Apart from the limit for what the user asks for, which must not wait for this.
		services.Configure<RateLimiterOptions>(o => o.AddPolicy(ReadPolicy, http => RateLimitPartition.GetFixedWindowLimiter(
			http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "",
			_ => new FixedWindowRateLimiterOptions { PermitLimit = ReadsPerMinute, Window = TimeSpan.FromMinutes(1) })));
		return services;
	}

	public static IEndpointRouteBuilder MapHandwriting(this IEndpointRouteBuilder app)
	{
		var group = app.MapGroup("/api/vaults/{vaultId:guid}/handwriting").RequireAuthorization().WithTags("Handwriting")
			.RequireFeature(Features.HandwritingSearch);

		group.MapGet("/", (Guid vaultId, ClaimsPrincipal user, HandwritingService svc, CancellationToken ct) =>
			svc.ListAsync(VaultEndpoints.UserId(user), vaultId, ct));

		group.MapPost("/sync", (Guid vaultId, HandwritingSyncRequest body, ClaimsPrincipal user, HandwritingService svc, CancellationToken ct) =>
			svc.SyncAsync(VaultEndpoints.UserId(user), vaultId, body, ct));

		// The body is the picture. The answer is a stream like that of the other AI requests, as reading takes a while.
		group.MapPost("/read", ReadAsync).RequireRateLimiting(ReadPolicy);

		return app;
	}

	private static async Task<IResult> ReadAsync(Guid vaultId, string? path, string? key, int page, HttpContext http, HandwritingService svc,
		HandwritingReads reads, AiService ai, AiClient client, ILogger<AiClient> log, CancellationToken ct)
	{
		var (entryId, known) = await svc.CheckAsync(VaultEndpoints.UserId(http.User), vaultId, path, key, ct);
		var picture = await PictureAsync(http.Request, ct);
		if (picture is null)
		{
			return Results.Problem("Send a PNG picture of up to 4 MB.", statusCode: StatusCodes.Status400BadRequest);
		}

		if (known || !reads.Start(entryId, key!))
		{
			return Results.Problem("Another device has read this, or is reading it.", statusCode: StatusCodes.Status409Conflict);
		}

		try
		{
			await AiEndpoints.StreamAsync(AiPrompts.BuildHandwriting(picture), http, ai, client, log,
				answer => svc.KeepAsync(entryId, key!, page, answer, ct));
			return Results.Empty;
		}
		finally
		{
			reads.End(entryId, key!);
		}
	}

	private static async Task<byte[]?> PictureAsync(HttpRequest request, CancellationToken ct)
	{
		using var buffer = new MemoryStream();
		var part = new byte[81920];
		for (int read; (read = await request.Body.ReadAsync(part, ct)) > 0;)
		{
			buffer.Write(part, 0, read);
			if (buffer.Length > MaxPictureBytes)
			{
				return null;
			}
		}

		var bytes = buffer.ToArray();
		return bytes is [0x89, (byte)'P', (byte)'N', (byte)'G', ..] ? bytes : null;
	}
}
