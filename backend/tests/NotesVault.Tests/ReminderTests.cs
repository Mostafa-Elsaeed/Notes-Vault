using System.Buffers.Text;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Reminders;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public sealed class ReminderTests(ApiFactory server) : IClassFixture<ApiFactory>
{
	private sealed record PushInfo(string PublicKey, int Devices);

	/// <summary>A browser that can read what is sent to it.</summary>
	private sealed class Browser : IDisposable
	{
		private readonly ECDiffieHellman _key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
		private readonly byte[] _auth = RandomNumberGenerator.GetBytes(WebPush.SecretLength);

		public string Endpoint { get; } = $"https://push.example/{Guid.NewGuid():N}";
		private byte[] Point => _key.ExportParameters(false) is var p ? [4, .. p.Q.X!, .. p.Q.Y!] : [];
		public object SignUp => new { endpoint = Endpoint, keys = new { p256dh = Base64Url.EncodeToString(Point), auth = Base64Url.EncodeToString(_auth) } };

		public string Read(byte[] body)
		{
			var salt = body[..16];
			var sender = body[21..86];
			using var theirs = ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = sender[1..33], Y = sender[33..] } });
			byte[] info = [.. "WebPush: info\0"u8, .. Point, .. sender];
			var secret = HKDF.DeriveKey(HashAlgorithmName.SHA256, _key.DeriveRawSecretAgreement(theirs.PublicKey), 32, _auth, info);
			using var aes = new AesGcm(HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 16, salt, "Content-Encoding: aes128gcm\0"u8.ToArray()), 16);
			var plain = new byte[body.Length - 86 - 16];
			aes.Decrypt(HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 12, salt, "Content-Encoding: nonce\0"u8.ToArray()), body[86..^16], body[^16..], plain);
			return Encoding.UTF8.GetString(plain[..^1]);
		}

		public void Dispose() => _key.Dispose();
	}

	private static long In(TimeSpan time) => DateTimeOffset.UtcNow.Add(time).ToUnixTimeMilliseconds();

	private static async Task<string> VaultAsync(HttpClient client) =>
		$"/api/vaults/{(await (await client.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id}";

	private static async Task SetAsync(HttpClient client, string vault, params (long At, string Title)[] items) =>
		(await client.PutAsJsonAsync($"{vault}/reminders", new { items = items.Select(i => new { at = i.At, title = i.Title, path = "Tasks/Inbox.md" }) })).EnsureSuccessStatusCode();

	private async Task SendDueAsync()
	{
		await using var scope = server.Services.CreateAsyncScope();
		await scope.ServiceProvider.GetRequiredService<ReminderService>().SendDueAsync(CancellationToken.None);
	}

	/// <summary>What was pushed since, as the browser reads it.</summary>
	private List<(string Url, byte[] Body, string Authorization)> Listen(HttpStatusCode answer = HttpStatusCode.Created)
	{
		var sent = new List<(string, byte[], string)>();
		server.Pushed = r =>
		{
			sent.Add((r.RequestUri!.ToString(), r.Content!.ReadAsByteArrayAsync().Result, r.Headers.GetValues("Authorization").Single()));
			return new HttpResponseMessage(answer);
		};
		return sent;
	}

	[Fact]
	public void The_example_of_the_standard_is_encrypted_the_same()
	{
		// RFC 8291, appendix A.
		static byte[] B(string text) => Base64Url.DecodeFromChars(text);
		var point = B("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
		using var own = ECDiffieHellman.Create(new ECParameters
		{
			Curve = ECCurve.NamedCurves.nistP256, D = B("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), Q = new ECPoint { X = point[1..33], Y = point[33..] },
		});
		var browser = new PushKeys("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg");
		var body = WebPush.Encrypt("When I grow up, I want to be a watermelon"u8.ToArray(), browser, own, B("DGv6ra1nlYgDCS1FRnbzlw"));
		Assert.Equal("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
			Base64Url.EncodeToString(body));
	}

	[Fact]
	public async Task A_reminder_reaches_the_browsers_of_its_owner_once()
	{
		using var browser = new Browser();
		var user = await server.UserClientAsync();
		var other = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		using var stranger = new Browser();
		(await user.PostAsJsonAsync("/api/push/devices", browser.SignUp)).EnsureSuccessStatusCode();
		(await other.PostAsJsonAsync("/api/push/devices", stranger.SignUp)).EnsureSuccessStatusCode();
		var info = (await user.GetFromJsonAsync<PushInfo>("/api/push"))!;
		Assert.Equal(1, info.Devices);

		var at = In(TimeSpan.FromSeconds(1.5));
		await SetAsync(user, vault, (at, "Call Omar ☎"), (In(TimeSpan.FromHours(1)), "Later"));
		var sent = Listen();
		await SendDueAsync();
		Assert.Empty(sent);

		await Task.Delay(1700);
		await SendDueAsync();
		await SendDueAsync();
		var (url, body, authorization) = Assert.Single(sent);
		Assert.Equal(browser.Endpoint, url);
		var message = JsonDocument.Parse(browser.Read(body)).RootElement;
		Assert.Equal(("Call Omar ☎", at, "Tasks/Inbox.md"), (message.GetProperty("title").GetString(), message.GetProperty("at").GetInt64(), message.GetProperty("path").GetString()));

		// Signed with the key that the browser knows.
		Assert.EndsWith($"k={info.PublicKey}", authorization);
		var token = authorization["vapid t=".Length..authorization.IndexOf(',')].Split('.');
		var point = Base64Url.DecodeFromChars(info.PublicKey);
		using var key = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = point[1..33], Y = point[33..] } });
		Assert.True(key.VerifyData(Encoding.ASCII.GetBytes($"{token[0]}.{token[1]}"), Base64Url.DecodeFromChars(token[2]), HashAlgorithmName.SHA256));
		Assert.Equal("https://push.example", JsonDocument.Parse(Base64Url.DecodeFromChars(token[1])).RootElement.GetProperty("aud").GetString());

		// A device whose clock is behind sends it again.
		await SetAsync(user, vault, (at, "Call Omar ☎"));
		await SendDueAsync();
		Assert.Single(sent);
	}

	[Fact]
	public async Task The_list_is_replaced_and_only_for_its_owner()
	{
		var user = await server.UserClientAsync();
		var other = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		await SetAsync(user, vault, (In(TimeSpan.FromHours(2)), "B"), (In(TimeSpan.FromHours(1)), "A"), (In(TimeSpan.FromHours(-1)), "Over"));
		Assert.Equal(["A", "B"], (await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!.Select(r => r.Title));
		await SetAsync(user, vault, (In(TimeSpan.FromHours(3)), "C"));
		Assert.Equal(["C"], (await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!.Select(r => r.Title));

		Assert.Empty((await other.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!);
		Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"{vault}/reminders", new { items = Array.Empty<object>() })).StatusCode);
		Assert.Equal(HttpStatusCode.Unauthorized, (await server.CreateClient().GetAsync("/api/reminders")).StatusCode);
	}

	[Fact]
	public async Task A_browser_that_is_gone_is_forgotten_and_one_has_a_single_user()
	{
		using var browser = new Browser();
		var first = await server.UserClientAsync();
		var second = await server.UserClientAsync();
		(await first.PostAsJsonAsync("/api/push/devices", browser.SignUp)).EnsureSuccessStatusCode();
		(await second.PostAsJsonAsync("/api/push/devices", browser.SignUp)).EnsureSuccessStatusCode();
		Assert.Equal(0, (await first.GetFromJsonAsync<PushInfo>("/api/push"))!.Devices);

		var sent = Listen();
		Assert.Equal(HttpStatusCode.NotFound, (await first.PostAsJsonAsync("/api/push/test", browser.SignUp)).StatusCode);
		Assert.Equal(HttpStatusCode.NoContent, (await second.PostAsJsonAsync("/api/push/test", browser.SignUp)).StatusCode);
		Assert.Contains("Reminders work", browser.Read(Assert.Single(sent).Body));

		Listen(HttpStatusCode.Gone);
		Assert.Equal(HttpStatusCode.BadRequest, (await second.PostAsJsonAsync("/api/push/test", browser.SignUp)).StatusCode);
		Assert.Equal(0, (await second.GetFromJsonAsync<PushInfo>("/api/push"))!.Devices);
	}

	[Fact]
	public async Task Locked_folders_and_a_feature_that_is_off_send_nothing()
	{
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		(await user.PutAsJsonAsync($"{vault}/files", new { path = "Private/.locked.json", content = "{}" })).EnsureSuccessStatusCode();
		var at = In(TimeSpan.FromHours(1));
		var items = new[] { new { at, title = "Secret", path = "Private/A.md" }, new { at, title = "Open", path = "A.md" } };
		(await user.PutAsJsonAsync($"{vault}/reminders", new { items })).EnsureSuccessStatusCode();
		Assert.Equal(["Open"], (await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!.Select(r => r.Title));

		(await admin.PutAsJsonAsync("/api/admin/features/reminders", new { on = false })).EnsureSuccessStatusCode();
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/reminders")).StatusCode);
		(await admin.PutAsJsonAsync("/api/admin/features/reminders", new { on = true })).EnsureSuccessStatusCode();
	}

	[Fact]
	public async Task Who_has_turned_reminders_off_gets_none()
	{
		using var browser = new Browser();
		var user = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		(await user.PostAsJsonAsync("/api/push/devices", browser.SignUp)).EnsureSuccessStatusCode();
		await SetAsync(user, vault, (In(TimeSpan.FromMilliseconds(200)), "Now"), (In(TimeSpan.FromHours(1)), "Later"));
		(await user.PutAsJsonAsync("/api/preferences/turnedOff", new { value = new[] { "reminders" } })).EnsureSuccessStatusCode();
		await Task.Delay(300);

		var sent = Listen();
		await SendDueAsync();
		Assert.DoesNotContain(sent, s => s.Url == browser.Endpoint);
		Assert.Empty((await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!);

		// Other things that are off, and what is no list at all, change nothing.
		foreach (var value in new object[] { new[] { "habits" }, new { reminders = true }, "reminders" })
		{
			(await user.PutAsJsonAsync("/api/preferences/turnedOff", new { value })).EnsureSuccessStatusCode();
			Assert.Equal(["Later"], (await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!.Select(r => r.Title));
		}
	}

	[Fact]
	public async Task Reminders_of_tasks_or_habits_that_are_off_are_held_back()
	{
		using var browser = new Browser();
		var admin = await server.AdminClientAsync();
		var user = await server.UserClientAsync();
		var vault = await VaultAsync(user);
		(await user.PostAsJsonAsync("/api/push/devices", browser.SignUp)).EnsureSuccessStatusCode();
		async Task SetOffAsync(params string[] value) => (await user.PutAsJsonAsync("/api/preferences/turnedOff", new { value })).EnsureSuccessStatusCode();
		async Task<string> TitlesAsync() => string.Join(" ", (await user.GetFromJsonAsync<List<ReminderDto>>("/api/reminders"))!.Select(r => r.Title));
		var (soon, later) = (In(TimeSpan.FromMilliseconds(400)), In(TimeSpan.FromHours(1)));
		// "Old" is from an app that does not say what it is from.
		var items = new (long At, string Title, string? Feature)[]
		{
			(soon, "Due", "tasks"), (soon, "Drink", "habits"), (later, "A", "tasks"), (later + 1, "B", "habits"), (later + 2, "C", "prayers"), (later + 3, "D", "focus"), (later + 4, "Old", null), (later + 5, "E", "nonsense"),
		};
		(await user.PutAsJsonAsync($"{vault}/reminders", new { items = items.Select(i => new { at = i.At, title = i.Title, path = "T.md", feature = i.Feature }) })).EnsureSuccessStatusCode();

		await SetOffAsync("tasks");
		await Task.Delay(500);
		var sent = Listen();
		await SendDueAsync();
		Assert.Contains("Drink", browser.Read(Assert.Single(sent, s => s.Url == browser.Endpoint).Body));
		Assert.Equal("B C D Old E", await TitlesAsync());
		await SetOffAsync("habits");
		Assert.Equal("A D Old E", await TitlesAsync());

		// Nothing was deleted, and what the admin turns off is off for all.
		await SetOffAsync();
		Assert.Equal("A B C D Old E", await TitlesAsync());
		(await admin.PutAsJsonAsync("/api/admin/features/prayers", new { on = false })).EnsureSuccessStatusCode();
		Assert.Equal("A B D Old E", await TitlesAsync());
		(await admin.PutAsJsonAsync("/api/admin/features/prayers", new { on = true })).EnsureSuccessStatusCode();
	}

	[Theory]
	[InlineData("http://push.example/a")]
	[InlineData("file:///etc/passwd")]
	[InlineData("https://user:pw@push.example/a")]
	[InlineData("")]
	public async Task Only_a_browser_can_sign_up(string endpoint)
	{
		using var browser = new Browser();
		var user = await server.UserClientAsync();
		var keys = JsonSerializer.SerializeToElement(browser.SignUp).GetProperty("keys");
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync("/api/push/devices", new { endpoint, keys })).StatusCode);
		var wrong = new { endpoint = "https://push.example/a", keys = new { p256dh = Base64Url.EncodeToString(new byte[65]), auth = "AAAA" } };
		Assert.Equal(HttpStatusCode.BadRequest, (await user.PostAsJsonAsync("/api/push/devices", wrong)).StatusCode);
	}
}
