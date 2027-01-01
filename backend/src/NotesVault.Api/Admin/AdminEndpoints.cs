using System.Security.Claims;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Admin;

public static class AdminEndpoints
{
	public static IEndpointRouteBuilder MapAdminEndpoints(this IEndpointRouteBuilder app)
	{
		var admin = app.MapGroup("/api/admin").RequireAuthorization(Roles.AdminPolicy).WithTags("Admin");

		admin.MapGet("/stats", (AdminService svc, CancellationToken ct) => svc.GetStatsAsync(ct));

		admin.MapGet("/users", (AdminService svc, CancellationToken ct) => svc.ListUsersAsync(ct));

		admin.MapPost("/users", async (CreateUserRequest body, AdminService svc, CancellationToken ct) =>
			Results.Ok(new { id = await svc.CreateUserAsync(body, ct) }));

		admin.MapPatch("/users/{userId:guid}", async (Guid userId, AdminUserUpdate body, ClaimsPrincipal user,
			AdminService svc, CancellationToken ct) =>
		{
			await svc.UpdateUserAsync(user.UserId(), userId, body, ct);
			return Results.NoContent();
		});

		admin.MapPost("/users/{userId:guid}/password", async (Guid userId, PasswordResetRequest body, AdminService svc,
			CancellationToken ct) =>
		{
			await svc.ResetPasswordAsync(userId, body.Password, ct);
			return Results.NoContent();
		});

		admin.MapPut("/users/{userId:guid}/quota", async (Guid userId, StorageQuotaRequest body, AdminService svc,
			CancellationToken ct) =>
		{
			await svc.SetQuotaAsync(userId, body.Bytes, ct);
			return Results.NoContent();
		});

		admin.MapDelete("/users/{userId:guid}", async (Guid userId, ClaimsPrincipal user, AdminService svc,
			CancellationToken ct) =>
		{
			await svc.DeleteUserAsync(user.UserId(), userId, ct);
			return Results.NoContent();
		});

		admin.MapGet("/settings", (ServerSettingsService svc, CancellationToken ct) => svc.GetAsync(ct));

		admin.MapPut("/settings", (ServerSettingsDto body, ServerSettingsService svc, CancellationToken ct) =>
			svc.UpdateAsync(body, ct));

		admin.MapPut("/features/{id}", (string id, FeatureSwitch body, ServerSettingsService svc, CancellationToken ct) =>
			svc.SetFeatureAsync(id, body.On, ct));

		return app;
	}
}
