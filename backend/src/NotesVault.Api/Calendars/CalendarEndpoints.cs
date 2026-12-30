using System.Security.Claims;
using NotesVault.Api.Admin;
using NotesVault.Api.Clipper;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Calendars;

public static class CalendarEndpoints
{
	/// <summary>Each one is a download from an address that the user chose.</summary>
	public const int AddsPerMinute = 10;

	private const string AddPolicy = "calendar-add";

	public static IServiceCollection AddCalendars(this IServiceCollection services)
	{
		services.AddMemoryCache();
		services.AddHttpClient(CalendarService.HttpClientName, c =>
			{
				c.Timeout = TimeSpan.FromSeconds(20);
				c.MaxResponseContentBufferSize = CalendarService.MaxBytes;
			})
			// They would write the secret addresses into the log.
			.RemoveAllLoggers()
			.ConfigurePrimaryHttpMessageHandler(s => PublicWeb.CreateHandler(s.GetRequiredService<IConfiguration>().GetValue(CalendarService.AllowPrivateKey, false)));
		services.AddScoped<CalendarService>();
		return services.AddPerMinuteLimit(AddPolicy, AddsPerMinute);
	}

	public static IEndpointRouteBuilder MapCalendars(this IEndpointRouteBuilder app)
	{
		var api = app.MapGroup("/api/calendars").RequireAuthorization().WithTags("Calendars").RequireFeature(Features.Calendars).NotInDemo();

		api.MapGet("/", (ClaimsPrincipal user, CalendarService svc, CancellationToken ct) => svc.ListAsync(VaultEndpoints.UserId(user), ct));

		api.MapPost("/", (AddCalendarRequest body, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.AddAsync(VaultEndpoints.UserId(user), body, ct)).RequireRateLimiting(AddPolicy);

		api.MapPut("/{id:guid}", (Guid id, ChangeCalendarRequest body, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.ChangeAsync(VaultEndpoints.UserId(user), id, body, ct));

		api.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(VaultEndpoints.UserId(user), id, ct);
			return Results.NoContent();
		});

		api.MapGet("/events", (DateOnly from, DateOnly to, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.GetEventsAsync(VaultEndpoints.UserId(user), from, to, ct));

		return app;
	}
}
