using System.Security.Cryptography;
using System.Text;

namespace NotesVault.Api;

/// <summary>Keys that this server gives to other servers and apps.</summary>
public static class IssuedKey
{
	/// <summary>All that is kept of a key. They are long and random, so a fast hash is enough.</summary>
	public static string Hash(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key)));
}
