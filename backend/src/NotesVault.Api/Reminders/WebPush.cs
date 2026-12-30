using System.Buffers.Binary;
using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace NotesVault.Api.Reminders;

/// <summary>What a browser gives out, so that messages only it can read can be sent to it.</summary>
/// <param name="P256dh">Its public key, in base64url.</param>
/// <param name="Auth">A secret that it shares with the server, in base64url.</param>
public record PushKeys(string P256dh, string Auth)
{
	public bool AreValid()
	{
		try
		{
			using var key = WebPush.PublicKey(Base64Url.DecodeFromChars(P256dh));
			return Base64Url.DecodeFromChars(Auth).Length == WebPush.SecretLength;
		}
		catch (Exception e) when (e is FormatException or CryptographicException or ArgumentException)
		{
			return false;
		}
	}
}

/// <summary>Messages to browsers: encrypted for the browser (RFC 8291), and signed by this server (VAPID, RFC 8292).</summary>
public static class WebPush
{
	public const int SecretLength = 16;

	private const int PointLength = 65;
	private const int TagLength = 16;
	private const int RecordSize = 4096;

	/// <summary>One record has to be enough.</summary>
	public const int MaxMessage = RecordSize - PointLength - 21 - TagLength - 1;

	public static byte[] Encrypt(byte[] message, PushKeys browser)
	{
		using var own = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
		return Encrypt(message, browser, own, RandomNumberGenerator.GetBytes(16));
	}

	/// <summary>With a given key and salt, for the example in the standard.</summary>
	public static byte[] Encrypt(byte[] message, PushKeys browser, ECDiffieHellman own, byte[] salt)
	{
		ArgumentOutOfRangeException.ThrowIfGreaterThan(message.Length, MaxMessage);
		var theirPoint = Base64Url.DecodeFromChars(browser.P256dh);
		var ownPoint = Point(own.ExportParameters(false));
		using var theirs = PublicKey(theirPoint);
		var shared = own.DeriveRawSecretAgreement(theirs.PublicKey);

		byte[] info = [.. "WebPush: info\0"u8, .. theirPoint, .. ownPoint];
		var secret = HKDF.DeriveKey(HashAlgorithmName.SHA256, shared, 32, Base64Url.DecodeFromChars(browser.Auth), info);
		var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 16, salt, "Content-Encoding: aes128gcm\0"u8.ToArray());
		var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 12, salt, "Content-Encoding: nonce\0"u8.ToArray());

		// The last byte says that no other record follows.
		byte[] plain = [.. message, 2];
		var encrypted = new byte[plain.Length];
		var tag = new byte[TagLength];
		using var aes = new AesGcm(key, TagLength);
		aes.Encrypt(nonce, plain, encrypted, tag);

		var size = new byte[4];
		BinaryPrimitives.WriteUInt32BigEndian(size, RecordSize);
		return [.. salt, .. size, PointLength, .. ownPoint, .. encrypted, .. tag];
	}

	/// <summary>Says who sends the message. Push services only take it from the server that the browser has signed up with.</summary>
	public static string Authorization(ECDsa server, Uri endpoint, string contact, DateTimeOffset until)
	{
		var head = Encode(new { typ = "JWT", alg = "ES256" });
		var body = Encode(new { aud = endpoint.GetLeftPart(UriPartial.Authority), exp = until.ToUnixTimeSeconds(), sub = contact });
		var signature = server.SignData(Encoding.ASCII.GetBytes($"{head}.{body}"), HashAlgorithmName.SHA256);
		return $"vapid t={head}.{body}.{Base64Url.EncodeToString(signature)}, k={PublicKeyOf(server)}";
	}

	public static string PublicKeyOf(ECDsa key) => Base64Url.EncodeToString(Point(key.ExportParameters(false)));

	internal static ECDiffieHellman PublicKey(byte[] point)
	{
		if (point.Length != PointLength || point[0] != 4)
		{
			throw new CryptographicException("Not an uncompressed point of P-256.");
		}

		// Checks that the point is on the curve.
		return ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = point[1..33], Y = point[33..] } });
	}

	private static byte[] Point(ECParameters key) => [4, .. key.Q.X!, .. key.Q.Y!];

	private static string Encode(object part) => Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(part));
}
