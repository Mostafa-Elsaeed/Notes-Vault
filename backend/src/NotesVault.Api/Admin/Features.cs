namespace NotesVault.Api.Admin;

/// <summary>A part of the app that the admin can turn off for everyone. Turning one off never deletes anything.</summary>
/// <param name="Id">The name that the app and the setting <c>Features__Name</c> use.</param>
/// <param name="Key">Where the choice is stored.</param>
/// <param name="ConfigKey">The setting that gives the default.</param>
public record Feature(string Id, string Key, string ConfigKey);

public static class Features
{
	// These had a switch before there was a list of all; they keep their names.
	public static readonly Feature GitHub = new("github", "github.enabled", "GitHub:Enabled");
	public static readonly Feature Peers = new("peers", "peers.enabled", "Peers:Enabled");
	public static readonly Feature Plugins = new("plugins", "plugins.enabled", "Plugins:Enabled");
	public static readonly Feature Sharing = new("sharing", "sharing.enabled", "Sharing:Enabled");
	public static readonly Feature Mcp = new("mcp", "mcp.enabled", "Mcp:Enabled");
	public static readonly Feature Clipper = new("clipper", "clipper.enabled", "Clipper:Enabled");
	public static readonly Feature Voice = new("voice", "voice.enabled", "Features:Voice");

	/// <summary>Is off, too, when the AI mode is off: see <see cref="ServerSettingsService.IsOnAsync"/>.</summary>
	public static readonly Feature Ai = new("ai", "ai.enabled", "Features:Ai");

	public static readonly Feature Chat = Named("chat");
	public static readonly Feature HandwritingSearch = Named("handwritingSearch");
	public static readonly Feature Live = Named("live");
	public static readonly Feature History = Named("history");

	/// <summary>The rest is work of the app alone: the server only keeps the switch.</summary>
	public static readonly IReadOnlyList<Feature> All =
	[
		GitHub, Peers, Plugins, Sharing, Mcp, Clipper, Voice, Ai, Chat, HandwritingSearch, Live, History,
		Named("whiteboards"), Named("pdfInk"), Named("pdfExport"), Named("lockedFolders"), Named("supertags"), Named("citing"),
		Named("split"), Named("pullDown"), Named("codeDetection"), Named("arrangeTools"), Named("tiling"), Named("shortcuts"),
	];

	private static Feature Named(string id) => new(id, $"features.{id}", $"Features:{id}");

	/// <summary>Answers 403 while the feature is off.</summary>
	public static TBuilder RequireFeature<TBuilder>(this TBuilder builder, Feature feature) where TBuilder : IEndpointConventionBuilder =>
		builder.AddEndpointFilter(async (ctx, next) =>
		{
			var http = ctx.HttpContext;
			return await http.RequestServices.GetRequiredService<ServerSettingsService>().IsOnAsync(feature, http.RequestAborted)
				? await next(ctx)
				: Results.Problem("The admin has turned this feature off.", statusCode: StatusCodes.Status403Forbidden);
		});
}

public record FeatureSwitch(bool On);
