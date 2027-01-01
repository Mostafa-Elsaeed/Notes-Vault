namespace NotesVault.Api.Ai;

/// <summary>Who provides the key. Set by the admin.</summary>
public static class AiModes
{
	public const string Off = "off";
	/// <summary>Everyone uses the connection the admin set up.</summary>
	public const string Shared = "shared";
	/// <summary>Each user sets up their own.</summary>
	public const string Personal = "personal";

	public static readonly string[] All = [Off, Shared, Personal];
}

public static class AiProviders
{
	public const string Anthropic = "anthropic";
	public const string OpenAi = "openai";
	public const string Gemini = "gemini";
	/// <summary>Any server that speaks the OpenAI protocol: Ollama, LM Studio, OpenRouter...</summary>
	public const string Custom = "custom";

	/// <summary>The fixed address of each cloud provider; null for a custom server.</summary>
	public static string? BaseUrl(string provider) => provider switch
	{
		Anthropic => "https://api.anthropic.com",
		OpenAi => "https://api.openai.com/v1",
		Gemini => "https://generativelanguage.googleapis.com/v1beta/openai",
		_ => null,
	};

	public static bool IsKnown(string? provider) => provider is Anthropic or OpenAi or Gemini or Custom;
}

/// <summary>A connection as stored, without its key.</summary>
public record AiConnectionDto(string Provider, string? BaseUrl, string Model, bool HasKey);

/// <param name="ApiKey">Null keeps the stored key, as long as the provider and address stay the same.</param>
public record AiConnectionRequest(string? Provider, string? BaseUrl, string? Model, string? ApiKey);

public record AiStatusDto(string Mode, bool Available, string? Provider, string? Model, bool AllowCustomUrl, AiConnectionDto? Own,
	bool ReadHandwriting);

public record AiAdminDto(string Mode, bool AllowCustomUrl, AiConnectionDto? Shared);

public record AiAdminRequest(string? Mode, bool AllowCustomUrl);

public record AiHandwritingRequest(bool On);

public record AiRunRequest(string? Action, string? Text, string? Instruction = null, List<string>? KnownTags = null);

/// <param name="Role">"user" or "assistant", in turns; the first and the last are the user's.</param>
public record AiMessage(string Role, string Content);

/// <summary>A note, or the parts of it that fit the question, as picked by the browser.</summary>
public record AiNote(string Path, string Text, string? Modified = null);

/// <summary>What the AI may propose to do, with what is there already. The browser shows it to the user, and does it only after a yes.</summary>
/// <param name="Tasks">The open tasks, one per line; null when there are no tasks in this app.</param>
/// <param name="Habits">The same for habits.</param>
/// <param name="Lists">The lists of the tasks.</param>
/// <param name="Routines">The groups of the habits.</param>
/// <param name="Folders">Where a note can be put.</param>
public record AiAgent(List<string>? Tasks = null, List<string>? Habits = null, List<string>? Lists = null, List<string>? Routines = null,
	List<string>? Folders = null);

/// <param name="Today">The user's date, which may differ from the server's.</param>
/// <param name="Agent">Null for a chat that only answers.</param>
public record AiChatRequest(List<AiMessage>? Messages, List<AiNote>? Notes = null, string? OpenNote = null, string? Today = null,
	AiAgent? Agent = null);

/// <param name="Text">What is typed on the chosen part of a whiteboard.</param>
/// <param name="Notes">The text of the notes and PDFs that its cards lead to.</param>
/// <param name="Picture">A PNG of that part; null when the text says it all.</param>
public record AiBoardRequest(string? Task, string? Text = null, List<AiNote>? Notes = null, byte[]? Picture = null, string? Instruction = null);

/// <param name="Thorough">Whether the model should think more; actions on a note need little.</param>
/// <param name="Picture">A PNG that goes with the last message.</param>
public record AiPrompt(string System, IReadOnlyList<AiMessage> Messages, bool Thorough = false, byte[]? Picture = null);

/// <summary>One line of the answer stream.</summary>
public record AiChunk(string? Text = null, string? Error = null, bool? Done = null);

/// <summary>Everything needed to call a provider, with the key decrypted.</summary>
public record AiTarget(string Provider, string BaseUrl, string Model, string? ApiKey);

/// <summary>A provider failure, with a message meant for the user.</summary>
/// <param name="final">The same request would end the same way again.</param>
public class AiException(string message, bool final = false) : Exception(message)
{
	public bool Final => final;
}
