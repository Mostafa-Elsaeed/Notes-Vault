using System.Security.Claims;
using NotesVault.Api.Admin;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Voice;

public static class VoiceEndpoints
{
	public static IServiceCollection AddVoiceNotes(this IServiceCollection services)
	{
		services.AddHttpClient(SpeechModels.HttpClientName, client => client.Timeout = Timeout.InfiniteTimeSpan)
			.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(30) });
		services.AddSingleton<SpeechModels>();
		services.AddSingleton<ISpeechEngine, SpeechEngine>();
		services.AddSingleton<VoiceQueue>();
		services.AddScoped<VoiceService>();
		services.AddHostedService<VoiceWorker>();
		return services;
	}

	public static IEndpointRouteBuilder MapVoiceNotes(this IEndpointRouteBuilder app)
	{
		var voice = app.MapGroup("/api/voice").RequireAuthorization().WithTags("Voice notes").NotInDemo();

		voice.MapGet("/", (VoiceService svc, CancellationToken ct) => svc.GetStatusAsync(ct));

		voice.MapGet("/jobs", (ClaimsPrincipal user, VoiceService svc, CancellationToken ct) => svc.ListAsync(VaultEndpoints.UserId(user), ct));

		voice.MapPost("/jobs/{id:guid}/retry", async (Guid id, ClaimsPrincipal user, VoiceService svc, CancellationToken ct) =>
		{
			await svc.RetryAsync(VaultEndpoints.UserId(user), id, ct);
			return Results.NoContent();
		});

		voice.MapDelete("/jobs/{id:guid}", async (Guid id, ClaimsPrincipal user, VoiceService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(VaultEndpoints.UserId(user), id, ct);
			return Results.NoContent();
		});

		// A copy of a recording that the server can read (see AudioReader), before its job is added. It is large, so it comes in
		// parts: `from` is where the part starts.
		voice.MapPut("/converted/{id:guid}", async (Guid id, long? from, HttpContext http, VoiceService svc, CancellationToken ct) =>
		{
			await svc.SaveConvertedAsync(VaultEndpoints.UserId(http.User), id, from ?? 0, http.Request.Body, ct);
			return Results.NoContent();
		});

		app.MapPost("/api/vaults/{vaultId:guid}/voice/jobs", (Guid vaultId, VoiceJobRequest body, ClaimsPrincipal user, VoiceService svc,
			CancellationToken ct) => svc.AddAsync(VaultEndpoints.UserId(user), vaultId, body, ct)).RequireAuthorization().WithTags("Voice notes").NotInDemo();

		var admin = app.MapGroup("/api/admin/voice").RequireAuthorization(Roles.AdminPolicy).WithTags("Voice notes");

		admin.MapGet("/", (VoiceService svc, CancellationToken ct) => svc.GetAdminAsync(ct));

		admin.MapPut("/", (VoiceAdminRequest body, VoiceService svc, CancellationToken ct) => svc.UpdateAdminAsync(body, ct));

		return app;
	}
}
