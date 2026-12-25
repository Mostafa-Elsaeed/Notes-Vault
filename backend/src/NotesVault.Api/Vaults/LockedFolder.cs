using System.Text.Json;

namespace NotesVault.Api.Vaults;

/// <summary>
/// Locked folders are encrypted in the browser, and this server never gets the passphrase or a key. A folder is locked
/// when it holds a <see cref="Marker"/> file, which has the folder's key, encrypted with the passphrase. All the server
/// does is recognise encrypted files, so nothing readable ends up in such a folder, and leave them out of search,
/// AI apps and sharing. The format is written by frontend/src/lib/vault/crypto.ts.
/// </summary>
public static class LockedFolder
{
	public const string Marker = ".locked.json";
	public const string MarkerSuffix = "/" + Marker;

	private const string TextPrefix = "nvlock1:";
	private const int MinPayload = 24 + 16; // nonce and authentication tag

	private static ReadOnlySpan<byte> BytesPrefix => "NVLOCK1\0"u8;

	/// <param name="path">A path, or the lower-case key of one.</param>
	public static bool IsMarker(string path) => path.EndsWith(MarkerSuffix, StringComparison.OrdinalIgnoreCase);

	public static bool IsEncrypted(string? text)
	{
		if (text is null || !text.StartsWith(TextPrefix, StringComparison.Ordinal))
		{
			return false;
		}

		var payload = text.AsSpan(TextPrefix.Length);
		return System.Buffers.Text.Base64.IsValid(payload, out var length) && length >= MinPayload;
	}

	public static bool IsEncrypted(byte[]? bytes) =>
		bytes is not null && bytes.Length >= BytesPrefix.Length + MinPayload && bytes.AsSpan().StartsWith(BytesPrefix);

	/// <summary>The user is removing the lock: files are being written back as they were before.</summary>
	public static bool IsBeingRemoved(string? marker)
	{
		try
		{
			using var json = JsonDocument.Parse(marker ?? "");
			return json.RootElement.ValueKind == JsonValueKind.Object
				&& json.RootElement.TryGetProperty("removing", out var removing) && removing.ValueKind == JsonValueKind.True;
		}
		catch (JsonException)
		{
			return false;
		}
	}
}
