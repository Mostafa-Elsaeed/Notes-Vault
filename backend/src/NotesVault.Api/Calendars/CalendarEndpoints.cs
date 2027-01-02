using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Calendars.Sync;
using NotesVault.Api.Clipper;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars;

public static class CalendarEndpoints
{
	/// <summary>Each one is a download from an address that the user chose.</summary>
	public const int AddsPerMinute = 10;

	public const int ChangesPerMinute = 60;

	private const string AddPolicy = "calendar-add";
	private const string ChangePolicy = "calendar-change";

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
		services.AddHttpClient(CalendarProvider.HttpClientName, c =>
			{
				c.Timeout = TimeSpan.FromSeconds(20);
				c.MaxResponseContentBufferSize = CalendarService.MaxBytes;
			})
			// The addresses have the names of calendars, which often are addresses of people.
			.RemoveAllLoggers()
			// Following a redirect would hand the token to someone else.
			.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(10) });
		services.AddSingleton<ICalendarProvider, GoogleCalendars>();
		services.AddSingleton<ICalendarProvider, MicrosoftCalendars>();
		services.AddScoped<CalendarApps>();
		services.AddScoped<CalendarAccounts>();
		services.AddScoped<AccountEvents>();
		services.AddSingleton<GoogleTasks>();
		services.AddScoped<Sync.TaskNotes>();
		services.AddScoped<Sync.TaskSyncService>();
		return services.AddPerMinuteLimit(AddPolicy, AddsPerMinute).AddPerMinuteLimit(ChangePolicy, ChangesPerMinute);
	}

	public static IEndpointRouteBuilder MapCalendars(this IEndpointRouteBuilder app)
	{
		var api = app.MapGroup("/api/calendars").RequireAuthorization().WithTags("Calendars").RequireFeature(Features.Calendars).NotInDemo();

		api.MapGet("/", (ClaimsPrincipal user, CalendarService svc, CancellationToken ct) => svc.ListAsync(user.UserId(), ct));

		api.MapPost("/", (AddCalendarRequest body, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.AddAsync(user.UserId(), body, ct)).RequireRateLimiting(AddPolicy);

		api.MapPut("/{id:guid}", (Guid id, ChangeCalendarRequest body, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.ChangeAsync(user.UserId(), id, body, ct));

		api.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(user.UserId(), id, ct);
			return Results.NoContent();
		});

		api.MapGet("/events", (DateOnly from, DateOnly to, ClaimsPrincipal user, CalendarService svc, CancellationToken ct) =>
			svc.GetEventsAsync(user.UserId(), from, to, ct));

		MapAccounts(api.MapGroup("/accounts"));
		MapChanges(api.MapGroup("/{id:guid}/events").RequireRateLimiting(ChangePolicy));
		MapTaskSync(api.MapGroup("/tasks").RequireFeature(Features.TaskSync).RequireRateLimiting(ChangePolicy));
		MapAdmin(app.MapGroup("/api/admin/calendars").RequireAuthorization(Roles.AdminPolicy).WithTags("Calendars"));
		return app;
	}

	private static void MapAccounts(RouteGroupBuilder api)
	{
		api.MapGet("/", (ClaimsPrincipal user, CalendarAccounts svc, CancellationToken ct) => svc.ListAsync(user.UserId(), ct));

		api.MapPost("/connect", (ConnectCalendarRequest body, ClaimsPrincipal user, CalendarAccounts svc, CancellationToken ct) =>
			svc.BeginAsync(user.UserId(), body, ct));

		api.MapPost("/finish", (FinishCalendarRequest body, ClaimsPrincipal user, CalendarAccounts svc, CancellationToken ct) =>
			svc.FinishAsync(user.UserId(), body, ct)).RequireRateLimiting(AddPolicy);

		api.MapDelete("/{account:guid}", async (Guid account, ClaimsPrincipal user, CalendarAccounts svc, CancellationToken ct) =>
		{
			await svc.RemoveAsync(user.UserId(), account, ct);
			return Results.NoContent();
		});

		// Says whether Google Tasks (a service apart from the calendar) can be used for this account, so the admin learns if the API is still off.
		api.MapGet("/{account:guid}/tasks-check", async (Guid account, ClaimsPrincipal user, NotesDbContext db, CalendarAccounts svc, GoogleTasks tasks, CancellationToken ct) =>
		{
			var userId = user.UserId();
			var mine = await db.CalendarAccounts.AsNoTracking().AnyAsync(a => a.Id == account && a.UserId == userId && a.Provider == GoogleCalendars.Provider, ct);
			if (!mine)
			{
				return Results.NotFound();
			}

			var (_, token) = await CalendarAccounts.AskAsync(() => svc.OpenAsync(account, ct));
			return Results.Ok(await tasks.ProbeAsync(token, ct));
		});
	}

	/// <summary>Puts the vault's task notes into the connected Google account.</summary>
	private static void MapTaskSync(RouteGroupBuilder api)
	{
		api.MapPost("/sync", (SyncTasksRequest body, ClaimsPrincipal user, Sync.TaskSyncService svc, CancellationToken ct) =>
			svc.SyncToGoogleAsync(user.UserId(), body.VaultId, ct));

		// Which of a vault's tasks came from a connected account, so the app can show a label and keep them from being changed here.
		api.MapGet("/imported", (Guid vault, ClaimsPrincipal user, Sync.TaskSyncService svc, CancellationToken ct) =>
			svc.ImportedAsync(user.UserId(), vault, ct));
	}

	/// <summary>The id of an event is no part of the path: providers may put any characters into it.</summary>
	private static void MapChanges(RouteGroupBuilder api)
	{
		api.MapPost("/", async (Guid id, EventRequest body, ClaimsPrincipal user, AccountEvents svc, CancellationToken ct) =>
		{
			await svc.AddAsync(user.UserId(), id, body, ct);
			return Results.NoContent();
		});

		api.MapPatch("/", async (Guid id, string @event, EventRequest body, ClaimsPrincipal user, AccountEvents svc, CancellationToken ct) =>
		{
			await svc.ChangeAsync(user.UserId(), id, @event, body, ct);
			return Results.NoContent();
		});

		api.MapDelete("/", async (Guid id, string @event, ClaimsPrincipal user, AccountEvents svc, CancellationToken ct) =>
		{
			await svc.DeleteAsync(user.UserId(), id, @event, ct);
			return Results.NoContent();
		});
	}

	private static void MapAdmin(RouteGroupBuilder admin)
	{
		admin.MapGet("/", (CalendarApps svc, CancellationToken ct) => svc.ListAsync(ct));
		admin.MapPut("/{provider}", (string provider, CalendarAppRequest body, CalendarApps svc, CancellationToken ct) => svc.SaveAsync(provider, body, ct));
		admin.MapDelete("/{provider}", (string provider, CalendarApps svc, CancellationToken ct) => svc.RemoveAsync(provider, ct));
	}
}
