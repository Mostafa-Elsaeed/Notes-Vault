using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Preferences;

public record PreferenceRequest(JsonElement Value);

/// <summary>Settings that are the same on all devices of a user. The app decides which, and what is in them.</summary>
public static class PreferenceEndpoints
{
	/// <summary>Own icons are small pictures, and there can be many.</summary>
	public const int MaxLength = 3 * 1024 * 1024;

	private static readonly HashSet<string> Names = ["tools", "chatPlace", "shortcuts", "ownIcons", "prompt", "turnedOff"];

	public static IEndpointRouteBuilder MapPreferences(this IEndpointRouteBuilder app)
	{
		var api = app.MapGroup("/api/preferences").RequireAuthorization().WithTags("Preferences");

		api.MapGet("/", async (ClaimsPrincipal user, NotesDbContext db, CancellationToken ct) =>
		{
			var userId = VaultEndpoints.UserId(user);
			var all = await db.UserPreferences.AsNoTracking().Where(p => p.UserId == userId).ToListAsync(ct);
			return all.ToDictionary(p => p.Name, p => JsonSerializer.Deserialize<JsonElement>(p.Value));
		});

		api.MapPut("/{name}", async (string name, PreferenceRequest body, ClaimsPrincipal user, NotesDbContext db, CancellationToken ct) =>
		{
			if (!Names.Contains(name)) return Results.NotFound();
			var value = body.Value.ValueKind == JsonValueKind.Undefined ? "null" : body.Value.GetRawText();
			if (value.Length > MaxLength) return Results.Problem("This setting is too large to keep on the server.", statusCode: StatusCodes.Status413PayloadTooLarge);
			await SetAsync(db, VaultEndpoints.UserId(user), name, value, ct);
			return Results.NoContent();
		});

		return app;
	}

	private static async Task SetAsync(NotesDbContext db, Guid userId, string name, string value, CancellationToken ct)
	{
		Task<int> UpdateAsync() => db.UserPreferences.Where(p => p.UserId == userId && p.Name == name).ExecuteUpdateAsync(s => s.SetProperty(p => p.Value, value), ct);
		if (await UpdateAsync() > 0) return;
		db.UserPreferences.Add(new UserPreference { UserId = userId, Name = name, Value = value });
		try
		{
			await db.SaveChangesAsync(ct);
		}
		catch (DbUpdateException)
		{
			// Another device was first.
			db.ChangeTracker.Clear();
			if (await UpdateAsync() == 0) throw;
		}
	}
}
