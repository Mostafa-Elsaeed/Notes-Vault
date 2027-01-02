namespace NotesVault.Api.Admin;

/// <summary>A part of the app that the admin can turn off for everyone. Turning one off never deletes anything.</summary>
/// <param name="Id">The name that the app and the setting <c>Features__Name</c> use.</param>
/// <param name="Key">Where the choice is stored.</param>
/// <param name="ConfigKey">The setting that gives the default.</param>
/// <param name="Default">When that setting is not there.</param>
/// <param name="InDemo">Whether demo accounts have it: not what costs money, reaches other servers or publishes something.</param>
public record Feature(string Id, string Key, string ConfigKey, bool Default = true, bool InDemo = true);

public static class Features
{
	// These had a switch before there was a list of all; they keep their names.
	public static readonly Feature GitHub = new("github", "github.enabled", "GitHub:Enabled", InDemo: false);
	public static readonly Feature Peers = new("peers", "peers.enabled", "Peers:Enabled", InDemo: false);
	public static readonly Feature Plugins = new("plugins", "plugins.enabled", "Plugins:Enabled", InDemo: false);
	public static readonly Feature Sharing = new("sharing", "sharing.enabled", "Sharing:Enabled", InDemo: false);
	public static readonly Feature Mcp = new("mcp", "mcp.enabled", "Mcp:Enabled", InDemo: false);
	public static readonly Feature Clipper = new("clipper", "clipper.enabled", "Clipper:Enabled", InDemo: false);
	public static readonly Feature Voice = new("voice", "voice.enabled", "Features:Voice", InDemo: false);

	/// <summary>Is off, too, when the AI mode is off: see <see cref="ServerSettingsService.IsOnAsync"/>.</summary>
	public static readonly Feature Ai = new("ai", "ai.enabled", "Features:Ai", InDemo: false);

	public static readonly Feature Chat = Named("chat") with { InDemo = false };

	/// <summary>Lets the chat propose changes: see <see cref="Ai.AiAgent"/>.</summary>
	public static readonly Feature Agent = Named("agent") with { InDemo = false };
	public static readonly Feature HandwritingSearch = Named("handwritingSearch") with { InDemo = false };
	public static readonly Feature BoardAi = Named("boardAi") with { InDemo = false };
	public static readonly Feature Live = Named("live");
	public static readonly Feature History = Named("history");

	public static readonly Feature Export = Named("export");
	public static readonly Feature Reminders = Named("reminders") with { InDemo = false };

	// What reminders are from.
	public static readonly Feature Tasks = Named("tasks");
	public static readonly Feature Habits = Named("habits");
	public static readonly Feature Prayers = Named("prayers");
	public static readonly Feature Focus = Named("focus");

	/// <summary>Calendars of Google, Outlook and others. The small calendar of the app itself is "calendar".</summary>
	public static readonly Feature Calendars = Named("calendars") with { InDemo = false };

	/// <summary>Syncing tasks to a connected Google account.</summary>
	public static readonly Feature TaskSync = Named("taskSync") with { InDemo = false };

	/// <summary>Lets everyone in who can reach the server, so the admin has to want it.</summary>
	public static readonly Feature Demo = Named("demo") with { Default = false };

	/// <summary>The rest is work of the app alone: the server only keeps the switch.</summary>
	public static readonly IReadOnlyList<Feature> All =
	[
		GitHub, Peers, Plugins, Sharing, Mcp, Clipper, Voice, Ai, Chat, Agent, HandwritingSearch, BoardAi, Live, History, Export, Reminders, Calendars, TaskSync, Demo,
		Named("whiteboards"), Named("pdfInk"), Named("pdfExport"), Named("lockedFolders"), Named("calendar"), Tasks, Habits, Prayers, Focus, Named("missed"), Named("templates"), Named("folderIcons"), Named("tables"), Named("formulas"), Named("citing"),
		Named("split"), Named("pullDown"), Named("codeDetection"), Named("arrangeTools"), Named("ownIcons"), Named("tiling"), Named("shortcuts"), Named("promptOwn"), Named("storageBar"),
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
