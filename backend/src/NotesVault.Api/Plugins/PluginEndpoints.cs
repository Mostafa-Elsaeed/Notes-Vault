using System.Security.Claims;
using NotesVault.Api.Demo;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Plugins;

public static class PluginEndpoints
{
	public static IServiceCollection AddPlugins(this IServiceCollection services)
	{
		services.AddHttpClient(PluginInstaller.HttpClientName, client =>
		{
			client.Timeout = TimeSpan.FromSeconds(60);
			client.DefaultRequestHeaders.UserAgent.ParseAdd("NotesVault");
		});
		services.AddScoped<PluginInstaller>();
		return services;
	}

	public static IEndpointRouteBuilder MapPluginEndpoints(this IEndpointRouteBuilder app)
	{
		app.MapGet("/api/plugins/directory", (PluginInstaller installer, CancellationToken ct) => installer.DirectoryAsync(ct))
			.RequireAuthorization()
			.NotInDemo()
			.WithTags("Plugins");

		app.MapPost("/api/vaults/{vaultId:guid}/plugins", (Guid vaultId, InstallPluginRequest body, ClaimsPrincipal user,
				PluginInstaller installer, CancellationToken ct) => installer.InstallAsync(VaultEndpoints.UserId(user), vaultId, body.Id, ct))
			.RequireAuthorization()
			.NotInDemo()
			.WithTags("Plugins");

		return app;
	}
}
