using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NotesVault.Api.Admin;
using NotesVault.Api.Peers;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Mcp;

public record McpKeyDto(Guid Id, string Name, Guid VaultId, string VaultName, bool CanSuggest, long CreatedAt, long? LastUsedAt);

public record McpOverviewDto(bool Enabled, IReadOnlyList<McpKeyDto> Keys);

public record CreateMcpKeyRequest(string? Name, Guid VaultId, bool CanSuggest);

/// <param name="Key">Shown this once; only its hash is stored.</param>
public record CreatedMcpKeyDto(McpKeyDto Info, string Key);

/// <summary>The keys a user gives to AI apps. Each one opens a single vault.</summary>
public class McpKeyService(NotesDbContext db, ServerSettingsService settings, TimeProvider time)
{
	public const string Prefix = "nvk_";
	public const int MaxKeysPerUser = 50;

	public async Task<McpOverviewDto> ListAsync(Guid userId, CancellationToken ct)
	{
		var keys = await db.McpKeys.AsNoTracking().Include(k => k.Vault)
			.Where(k => k.Vault!.OwnerId == userId)
			.OrderBy(k => k.CreatedAt)
			.ToListAsync(ct);
		return new McpOverviewDto((await settings.GetAsync(ct)).McpEnabled, keys.Select(k => ToDto(k, k.Vault!.Name)).ToList());
	}

	public async Task<CreatedMcpKeyDto> CreateAsync(Guid userId, CreateMcpKeyRequest request, CancellationToken ct)
	{
		var name = request.Name?.Trim() ?? "";
		if (name.Length is 0 or > 100)
		{
			throw new VaultException(VaultError.BadRequest, "Enter a name of up to 100 characters.");
		}

		var vault = await db.Vaults.AsNoTracking().FirstOrDefaultAsync(v => v.Id == request.VaultId && v.OwnerId == userId, ct)
			?? throw new VaultException(VaultError.NotFound, "Vault not found.");
		if (await db.McpKeys.CountAsync(k => k.Vault!.OwnerId == userId, ct) >= MaxKeysPerUser)
		{
			throw new VaultException(VaultError.BadRequest, "You have too many keys. Remove one you no longer use.");
		}

		var key = Prefix + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
		var row = new McpKey
		{
			Id = Guid.NewGuid(),
			VaultId = vault.Id,
			Name = name,
			KeyHash = PeerSyncService.HashKey(key),
			CanSuggest = request.CanSuggest,
			CreatedAt = time.GetUtcNow().UtcDateTime,
		};
		db.McpKeys.Add(row);
		await db.SaveChangesAsync(ct);
		return new CreatedMcpKeyDto(ToDto(row, vault.Name), key);
	}

	public async Task RemoveAsync(Guid userId, Guid id, CancellationToken ct)
	{
		if (await db.McpKeys.Where(k => k.Id == id && k.Vault!.OwnerId == userId).ExecuteDeleteAsync(ct) == 0)
		{
			throw new VaultException(VaultError.NotFound, "Key not found.");
		}
	}

	private static McpKeyDto ToDto(McpKey k, string vaultName) =>
		new(k.Id, k.Name, k.VaultId, vaultName, k.CanSuggest, Ms(k.CreatedAt), k.LastUsedAt is { } used ? Ms(used) : null);

	internal static long Ms(DateTime utc) => new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
}

/// <summary>Signs in an AI app by its key. The login cookie is not accepted here, and the key nowhere else.</summary>
public class McpKeyHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder,
	NotesDbContext db, ServerSettingsService settings) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
	public const string SchemeName = "McpKey";
	public const string VaultClaim = "nv:vault";
	public const string KeyClaim = "nv:key";
	public const string SuggestClaim = "nv:suggest";

	private static readonly TimeSpan LastUsedPrecision = TimeSpan.FromMinutes(5);

	protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
	{
		// Apps differ in whether they add "Bearer" to a key themselves.
		var value = Request.Headers.Authorization.ToString().Trim();
		var key = value.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? value["Bearer ".Length..].Trim() : value;
		if (key.Length == 0)
		{
			key = Request.Headers["X-Api-Key"].ToString().Trim();
		}

		if (!key.StartsWith(McpKeyService.Prefix, StringComparison.Ordinal))
		{
			return AuthenticateResult.NoResult();
		}

		var ct = Context.RequestAborted;
		var hash = PeerSyncService.HashKey(key);
		var row = await db.McpKeys.AsNoTracking()
			.Where(k => k.KeyHash == hash && !k.Vault!.Owner!.IsDisabled)
			.Select(k => new { k.Id, k.VaultId, k.Vault!.OwnerId, k.CanSuggest, k.LastUsedAt })
			.FirstOrDefaultAsync(ct);
		if (row is null || !(await settings.GetAsync(ct)).McpEnabled)
		{
			return AuthenticateResult.Fail("The key is not valid.");
		}

		var now = TimeProvider.GetUtcNow().UtcDateTime;
		if (row.LastUsedAt is null || now - row.LastUsedAt > LastUsedPrecision)
		{
			await db.McpKeys.Where(k => k.Id == row.Id).ExecuteUpdateAsync(s => s.SetProperty(k => k.LastUsedAt, now), ct);
		}

		var identity = new ClaimsIdentity(SchemeName);
		identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, row.OwnerId.ToString()));
		identity.AddClaim(new Claim(VaultClaim, row.VaultId.ToString()));
		identity.AddClaim(new Claim(KeyClaim, row.Id.ToString()));
		if (row.CanSuggest)
		{
			identity.AddClaim(new Claim(SuggestClaim, "true"));
		}

		return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
	}

	protected override Task HandleChallengeAsync(AuthenticationProperties properties)
	{
		Response.StatusCode = StatusCodes.Status401Unauthorized;
		Response.Headers.WWWAuthenticate = "Bearer";
		return Task.CompletedTask;
	}
}
