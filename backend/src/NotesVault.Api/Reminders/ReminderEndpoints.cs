using System.Security.Claims;
using NotesVault.Api.Admin;
using NotesVault.Api.Clipper;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Reminders;

public static class ReminderEndpoints
{
	public const int TestsPerMinute = 10;

	private const string TestPolicy = "reminder-test";

	public static IServiceCollection AddReminders(this IServiceCollection services)
	{
		// Browsers name the address, so it must not lead into the server's own network.
		services.AddHttpClient(PushSender.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(20))
			.ConfigurePrimaryHttpMessageHandler(() => PublicWeb.CreateHandler(allowPrivate: false));
		services.AddScoped<PushSender>();
		services.AddScoped<ReminderService>();
		services.AddHostedService<ReminderWorker>();
		return services.AddPerMinuteLimit(TestPolicy, TestsPerMinute);
	}

	public static IEndpointRouteBuilder MapReminders(this IEndpointRouteBuilder app)
	{
		var api = app.MapGroup("/api").RequireAuthorization().WithTags("Reminders").RequireFeature(Features.Reminders).NotInDemo();

		api.MapPut("/vaults/{vaultId:guid}/reminders", async (Guid vaultId, RemindersRequest body, ClaimsPrincipal user, ReminderService svc,
			CancellationToken ct) =>
		{
			await svc.SetAsync(VaultEndpoints.UserId(user), vaultId, body, ct);
			return Results.NoContent();
		});

		api.MapGet("/reminders", (ClaimsPrincipal user, ReminderService svc, CancellationToken ct) => svc.ListAsync(VaultEndpoints.UserId(user), ct));

		api.MapGet("/push", async (ClaimsPrincipal user, ReminderService svc, PushSender push, CancellationToken ct) => new
		{
			publicKey = await push.GetPublicKeyAsync(ct),
			devices = await svc.CountDevicesAsync(VaultEndpoints.UserId(user), ct),
		});

		api.MapPost("/push/devices", async (PushDeviceRequest body, ClaimsPrincipal user, ReminderService svc, CancellationToken ct) =>
		{
			await svc.AddDeviceAsync(VaultEndpoints.UserId(user), body, ct);
			return Results.NoContent();
		});

		api.MapPost("/push/devices/remove", async (PushDeviceRequest body, ClaimsPrincipal user, ReminderService svc, CancellationToken ct) =>
		{
			await svc.RemoveDeviceAsync(VaultEndpoints.UserId(user), body.Endpoint, ct);
			return Results.NoContent();
		});

		api.MapPost("/push/test", async (PushDeviceRequest body, ClaimsPrincipal user, ReminderService svc, CancellationToken ct) =>
		{
			await svc.TestAsync(VaultEndpoints.UserId(user), body.Endpoint, ct);
			return Results.NoContent();
		}).RequireRateLimiting(TestPolicy);

		return app;
	}
}
