using System.Text.Json;

namespace NotesVault.Api.Vaults;

/// <summary>Whiteboards are Excalidraw files: JSON with one object per line, shape or text.</summary>
public static class Whiteboard
{
	public const string Extension = ".excalidraw";

	public static bool Is(string path) => path.EndsWith(Extension, StringComparison.OrdinalIgnoreCase);

	/// <summary>The typed text on a board, without its handwriting. Empty when the file is damaged.</summary>
	public static string Text(string? content)
	{
		if (string.IsNullOrWhiteSpace(content))
		{
			return "";
		}

		try
		{
			using var json = JsonDocument.Parse(content);
			if (json.RootElement.ValueKind != JsonValueKind.Object
				|| !json.RootElement.TryGetProperty("elements", out var elements) || elements.ValueKind != JsonValueKind.Array)
			{
				return "";
			}

			return string.Join('\n', elements.EnumerateArray()
				.Where(e => e.ValueKind == JsonValueKind.Object && !(e.TryGetProperty("isDeleted", out var gone) && gone.ValueKind == JsonValueKind.True))
				// "text" has the line breaks that fit its box, "originalText" is as typed.
				.Select(e => Value(e, "originalText") ?? Value(e, "text"))
				.OfType<string>());
		}
		catch (JsonException)
		{
			return "";
		}
	}

	private static string? Value(JsonElement element, string name) =>
		element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}
