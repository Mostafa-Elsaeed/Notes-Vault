namespace NotesVault.Api.Vaults;

/// <summary>The files that hold handwriting: whiteboards, and what is written on a PDF ("Paper.pdf.ink", next to it).</summary>
public static class HandwritingFiles
{
	public const string Ink = ".pdf.ink";

	public static bool IsInk(string path) => path.EndsWith(Ink, StringComparison.OrdinalIgnoreCase);

	public static bool Is(string path) => IsInk(path) || Whiteboard.Is(path);
}
