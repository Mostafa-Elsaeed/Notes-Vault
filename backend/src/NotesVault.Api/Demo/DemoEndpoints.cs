using Microsoft.AspNetCore.Identity;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Demo;

public static class DemoEndpoints
{
	public const int StartsPerMinute = 20;

	private const string StartPolicy = "demo-start";

	public static IServiceCollection AddDemo(this IServiceCollection services)
	{
		services.AddHttpContextAccessor();
		services.AddSingleton<DemoLimitInterceptor>();
		services.AddScoped<DemoVault>();
		services.AddScoped<DemoAccounts>();
		services.AddHostedService<DemoCleaner>();
		// All visitors together: nobody is signed in yet.
		return services.AddPerMinuteLimit(StartPolicy, StartsPerMinute, _ => "all");
	}

	public static IEndpointRouteBuilder MapDemo(this IEndpointRouteBuilder app)
	{
		app.MapPost("/api/demo", async (DemoAccounts demos, SetupState setup, SignInManager<AppUser> signIn, CancellationToken ct) =>
		{
			if (setup.NeedsSetup)
			{
				return Results.Problem(SetupState.NotReady, statusCode: StatusCodes.Status403Forbidden);
			}

			await signIn.SignInAsync(await demos.CreateAsync(ct), isPersistent: true);
			return Results.NoContent();
		}).AllowAnonymous().RequireRateLimiting(StartPolicy).RequireFeature(Features.Demo).WithTags("Demo").OnlySmallRequests();
		return app;
	}
}
