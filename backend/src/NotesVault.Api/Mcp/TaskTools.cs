using System.ComponentModel;
using System.Security.Claims;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using ModelContextProtocol.Server;
using static NotesVault.Api.Mcp.McpTool;

namespace NotesVault.Api.Mcp;

/// <summary>Tasks and habits for AI apps. As with notes, nothing is made or changed before the user accepts it.</summary>
[McpServerToolType]
public class TaskTools(TaskReader tasks, SuggestionService suggestions)
{
	private const string Waits = "It is not done until the user accepts it in Quanta, so do not say that it is.";
	private const string DayHelp = "The day, as YYYY-MM-DD.";
	private const string TimeHelp = "The time, as HH:MM.";
	private const string RepeatHelp = "In English: \"every day\", \"every weekday\", \"every monday and thursday\", \"every 2 weeks\", \"every month on the 5th\".";
	private const string RemindHelp = "How long before to remind: \"10m\", \"1h30m\", \"1d\".";
	private const string PriorityHelp = "high, medium or low.";
	private const string TagsHelp = "Tags without \"#\".";
	private const string DetailsHelp = "More about it, in Markdown.";
	private const string ItemHelp = "The title of the task or habit, exactly as list_tasks gives it.";

	[McpServerTool(Name = "list_tasks", Title = "List tasks and habits", ReadOnly = true, OpenWorld = false)]
	[Description("Lists the user's tasks, or the habits, each with its list and what is set for it: %Status, @Date (day/month/year), @Time, *Repeat, ^Reminder, !Priority and #tags.")]
	public Task<string> ListAsync(ClaimsPrincipal user, [Description("The habits instead of the tasks.")] bool habits = false,
		[Description("Also the tasks that are done.")] bool include_done = false, CancellationToken ct = default) =>
		RunAsync(() => tasks.ListAsync(VaultId(user), habits, include_done, ct));

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_task", Title = "Suggest a task", Destructive = false, OpenWorld = false)]
	[Description("Suggests a new task. " + Waits)]
	public Task<string> SuggestTaskAsync(ClaimsPrincipal user, [Description("What there is to do, in the user's language.")] string title,
		[Description(DayHelp)] string? day = null, [Description(TimeHelp)] string? time = null, [Description(RepeatHelp)] string? repeat = null,
		[Description(RemindHelp)] string? remind = null, [Description(PriorityHelp)] string? priority = null,
		[Description("The list it belongs to. Use one that is there when it fits; the Inbox when left out.")] string? list = null,
		[Description(TagsHelp)] string[]? tags = null, [Description(DetailsHelp)] string? details = null, [Description(ReasonHelp)] string? reason = null,
		CancellationToken ct = default) =>
		SuggestAsync(user, "task", title, new() { ["title"] = title, ["day"] = day, ["time"] = time, ["repeat"] = repeat, ["remind"] = remind,
			["priority"] = priority, ["list"] = list, ["details"] = details }, tags, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_habit", Title = "Suggest a habit", Destructive = false, OpenWorld = false)]
	[Description("Suggests a new habit: something to do regularly, which the user ticks for each day. " + Waits)]
	public Task<string> SuggestHabitAsync(ClaimsPrincipal user, [Description("What to do, in the user's language.")] string title,
		[Description(RepeatHelp + " Every day when left out.")] string? repeat = null, [Description(TimeHelp)] string? time = null,
		[Description(RemindHelp)] string? remind = null, [Description("The routine it belongs to, such as \"Gym days\"; none when left out.")] string? routine = null,
		[Description(TagsHelp)] string[]? tags = null, [Description(DetailsHelp)] string? details = null, [Description(ReasonHelp)] string? reason = null,
		CancellationToken ct = default) =>
		SuggestAsync(user, "habit", title, new() { ["title"] = title, ["repeat"] = repeat, ["time"] = time, ["remind"] = remind, ["list"] = routine,
			["details"] = details }, tags, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_task_change", Title = "Suggest changing a task or habit", Destructive = false, OpenWorld = false)]
	[Description("Suggests a change of a task or habit. Give only what changes. " + Waits)]
	public Task<string> SuggestChangeAsync(ClaimsPrincipal user, [Description(ItemHelp)] string item,
		[Description("Its new title.")] string? title = null, [Description(DayHelp)] string? day = null, [Description(TimeHelp)] string? time = null,
		[Description(RepeatHelp)] string? repeat = null, [Description(RemindHelp)] string? remind = null,
		[Description(PriorityHelp)] string? priority = null, [Description("The list or routine to move it to.")] string? list = null,
		[Description("todo, doing or done; or one of the user's own.")] string? status = null, [Description("Tags to add, without \"#\".")] string[]? tags = null,
		[Description(ReasonHelp)] string? reason = null, CancellationToken ct = default) =>
		SuggestAsync(user, "change", item, new() { ["item"] = item, ["title"] = title, ["day"] = day, ["time"] = time, ["repeat"] = repeat,
			["remind"] = remind, ["priority"] = priority, ["list"] = list, ["status"] = status }, tags, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_task_done", Title = "Suggest ticking a task or habit", Destructive = false, OpenWorld = false)]
	[Description("Suggests marking a task as done, or a habit as done for today. " + Waits)]
	public Task<string> SuggestDoneAsync(ClaimsPrincipal user, [Description(ItemHelp)] string item, [Description(ReasonHelp)] string? reason = null,
		CancellationToken ct = default) => SuggestAsync(user, "done", item, new() { ["item"] = item }, null, reason, ct);

	[Authorize(Policy = McpEndpoints.SuggestPolicy)]
	[McpServerTool(Name = "suggest_task_deletion", Title = "Suggest deleting a task or habit", Destructive = false, OpenWorld = false)]
	[Description("Suggests deleting a task or habit. " + Waits)]
	public Task<string> SuggestDeletionAsync(ClaimsPrincipal user, [Description(ItemHelp)] string item, [Description(ReasonHelp)] string? reason = null,
		CancellationToken ct = default) => SuggestAsync(user, "delete", item, new() { ["item"] = item }, null, reason, ct);

	/// <summary>The same words as in the AI chat: see lib/agent/actions.ts in the browser.</summary>
	private Task<string> SuggestAsync(ClaimsPrincipal user, string kind, string title, Dictionary<string, string?> fields, string[]? tags, string? reason,
		CancellationToken ct) => RunAsync(async () =>
	{
		var action = new JsonObject { ["do"] = kind };
		foreach (var (name, value) in fields.Where(f => !string.IsNullOrWhiteSpace(f.Value)))
		{
			action[name] = value;
		}

		if (tags is { Length: > 0 })
		{
			action["tags"] = new JsonArray([.. tags.Select(t => (JsonNode?)JsonValue.Create(t))]);
		}

		await suggestions.SuggestActionAsync(VaultId(user), KeyId(user), title, action, reason, ct);
		return $"Suggested: {title}. It waits for the user to accept or reject it in Quanta.";
	});
}
