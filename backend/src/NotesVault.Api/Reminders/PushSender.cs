using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Api.Reminders;

/// <summary>What a browser shows. The app makes the text of the time, in the time zone of the device.</summary>
public record PushMessage(string Title, long? At = null, Guid? VaultId = null, string? Path = null);

/// <summary>Sends messages to the browsers of users, through the services of their makers.</summary>
public class PushSender(NotesDbContext db, ServerSettingsService settings, IDataProtectionProvider protection, IHttpClientFactory http,
	IConfiguration config, TimeProvider time, ILogger<PushSender> logger)
{
	public const string HttpClientName = "push";

	private const string ServerKeySetting = "push.key";

	/// <summary>Push services want an address of whoever runs the sender. It must not be one of a user.</summary>
	private const string ProjectPage = "https://github.com/cloudcodes-uk/Quanta-Vault";

	/// <summary>How long the service keeps a message for a device that is off.</summary>
	private static readonly TimeSpan KeepFor = TimeSpan.FromDays(1);

	private static readonly TimeSpan BeforeSecondTry = TimeSpan.FromSeconds(3);
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
	private static readonly SemaphoreSlim MakingKey = new(1, 1);

	private readonly IDataProtector _keys = protection.CreateProtector("NotesVault.Push");

	public string Protect(PushKeys keys) => _keys.Protect(JsonSerializer.Serialize(keys));

	public async Task<string> GetPublicKeyAsync(CancellationToken ct)
	{
		using var key = await ServerKeyAsync(ct);
		return WebPush.PublicKeyOf(key);
	}

	/// <summary>Forgets the browser when it does not want messages any more; the caller saves.</summary>
	/// <returns>Whether the message is on its way.</returns>
	public async Task<bool> SendAsync(PushDevice device, PushMessage message, CancellationToken ct)
	{
		try
		{
			var keys = JsonSerializer.Deserialize<PushKeys>(_keys.Unprotect(device.EncryptedKeys))!;
			var body = WebPush.Encrypt(JsonSerializer.SerializeToUtf8Bytes(message, Json), keys);
			using var server = await ServerKeyAsync(ct);
			for (var isLast = false; ; isLast = true)
			{
				var status = await PostAsync(new Uri(device.Endpoint), body, server, ct);
				if (status is HttpStatusCode.NotFound or HttpStatusCode.Gone)
				{
					db.PushDevices.Remove(device);
					return false;
				}

				if ((int)status is >= 200 and < 300)
				{
					return true;
				}

				if (isLast || (int)status is not (429 or >= 500))
				{
					logger.LogWarning("A push service answered {Status}", (int)status);
					return false;
				}

				await Task.Delay(BeforeSecondTry, time, ct);
			}
		}
		catch (Exception e) when (e is HttpRequestException or CryptographicException || (e is TaskCanceledException && !ct.IsCancellationRequested))
		{
			logger.LogWarning(e, "A reminder could not be sent");
			return false;
		}
	}

	private async Task<HttpStatusCode> PostAsync(Uri endpoint, byte[] body, ECDsa server, CancellationToken ct)
	{
		var content = new ByteArrayContent(body);
		content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
		content.Headers.ContentEncoding.Add("aes128gcm");
		using var request = new HttpRequestMessage(HttpMethod.Post, endpoint) { Content = content };
		request.Headers.TryAddWithoutValidation("Authorization",
			WebPush.Authorization(server, endpoint, config["Push:Contact"] ?? ProjectPage, time.GetUtcNow().AddHours(12)));
		request.Headers.TryAddWithoutValidation("TTL", ((int)KeepFor.TotalSeconds).ToString());
		request.Headers.TryAddWithoutValidation("Urgency", "high");
		using var response = await http.CreateClient(HttpClientName).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
		return response.StatusCode;
	}

	/// <summary>Made once. With another one, all browsers would have to sign up again.</summary>
	private async Task<ECDsa> ServerKeyAsync(CancellationToken ct)
	{
		await MakingKey.WaitAsync(ct);
		try
		{
			var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
			if (await settings.GetValueAsync(ServerKeySetting, ct) is { } stored)
			{
				key.ImportPkcs8PrivateKey(Convert.FromBase64String(_keys.Unprotect(stored)), out _);
				return key;
			}

			await settings.SetAsync(ServerKeySetting, _keys.Protect(Convert.ToBase64String(key.ExportPkcs8PrivateKey())), ct);
			await db.SaveChangesAsync(ct);
			return key;
		}
		finally
		{
			MakingKey.Release();
		}
	}
}
