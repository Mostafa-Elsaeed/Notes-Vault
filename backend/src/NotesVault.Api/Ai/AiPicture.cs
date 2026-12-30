namespace NotesVault.Api.Ai;

/// <summary>What is accepted as a picture for a model to look at.</summary>
public static class AiPicture
{
	public const int MaxBytes = 4 * 1024 * 1024;
	public const string Problem = "Send a PNG picture of up to 4 MB.";

	public static bool IsUsable(byte[] bytes) =>
		bytes.Length <= MaxBytes && bytes is [0x89, (byte)'P', (byte)'N', (byte)'G', ..];
}
