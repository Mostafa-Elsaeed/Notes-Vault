using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Admin;
using NotesVault.Api.Ai;
using NotesVault.Api.Calendars;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Clipper;
using NotesVault.Api.GitHub;
using NotesVault.Api.Peers;
using NotesVault.Api.Plugins;
using NotesVault.Api.Reminders;
using NotesVault.Api.Voice;

namespace NotesVault.Tests;

/// <summary>Runs the real API, with real migrations, against a throw-away SQLite database.</summary>
public class ApiFactory : WebApplicationFactory<Program>
{
	public const string Password = "Sup3r-secret!";

	private readonly string _dbPath = Path.Combine(Path.GetTempPath(), $"notesvault-test-{Guid.NewGuid():N}.db");
	private readonly SemaphoreSlim _setupLock = new(1, 1);
	private string? _adminEmail;

	/// <summary>Extra configuration for a test's server.</summary>
	public Dictionary<string, string?> Settings { get; } = new();

	/// <summary>Where GitHub API calls of this server go.</summary>
	public FakeGitHub GitHub { get; } = new();

	/// <summary>Where this server's calls to linked servers go (another test server), if anywhere.</summary>
	public Func<HttpMessageHandler>? PeerHandler { get; set; }

	/// <summary>Where plugin downloads of this server go.</summary>
	public FakeWeb Web { get; } = new();

	/// <summary>Where this server's AI requests go.</summary>
	public FakeAi Ai { get; } = new();

	/// <summary>What the web clipper of this server downloads.</summary>
	public Func<HttpRequestMessage, HttpResponseMessage> Clipped { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.NotFound);

	/// <summary>The makers of browsers, who pass reminders on.</summary>
	public Func<HttpRequestMessage, HttpResponseMessage> Pushed { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.Created);

	/// <summary>The servers with the calendars of the users.</summary>
	public Func<HttpRequestMessage, HttpResponseMessage> Calendars { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.NotFound);

	/// <summary>Google and Microsoft, with the calendars of connected accounts.</summary>
	public FakeCalendars Providers { get; } = new();

	/// <summary>What this server hears in recordings.</summary>
	public FakeSpeech Speech { get; } = new();

	private sealed class AnsweringHandler(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
	{
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			var response = answer(request);
			response.RequestMessage = request;
			return Task.FromResult(response);
		}
	}

	protected override void ConfigureWebHost(IWebHostBuilder builder)
	{
		builder.UseSetting("Database:Provider", "Sqlite");
		builder.UseSetting("ConnectionStrings:Notes", $"Data Source={_dbPath};Pooling=False");
		builder.UseSetting("Voice:Path", _dbPath + "-voice");
		builder.UseSetting("GitHub:BackgroundSync", "false");
		builder.UseSetting("Peers:BackgroundSync", "false");
		builder.UseSetting("Reminders:Background", "false");
		// Tests create many accounts quickly; the sign-in rate limits would wrongly block that. A test that
		// checks the limits themselves lowers these again through Settings.
		builder.UseSetting("Auth:RegistrationsPerMinute", "100000");
		builder.UseSetting("Auth:SignInsPerMinutePerCaller", "100000");
		builder.UseSetting("Auth:CallsPerMinutePerUser", "100000");
		foreach (var (key, value) in Settings)
		{
			builder.UseSetting(key, value);
		}

		builder.ConfigureTestServices(services =>
		{
			services.AddSingleton<ISpeechEngine>(Speech);
			services.AddHttpClient(GitHubClient.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => GitHub);
			services.AddHttpClient(PluginInstaller.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => Web);
			services.AddHttpClient(AiClient.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => Ai);
			services.AddHttpClient(WebClipper.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new AnsweringHandler(r => Clipped(r)));
			services.AddHttpClient(PushSender.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new AnsweringHandler(r => Pushed(r)));
			services.AddHttpClient(CalendarService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new AnsweringHandler(r => Calendars(r)));
			services.AddHttpClient(CalendarProvider.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new AnsweringHandler(Providers.Answer));
			services.AddHttpClient(PeerClients.HttpClientName).ConfigurePrimaryHttpMessageHandler(() =>
				PeerHandler?.Invoke() ?? throw new HttpRequestException("No linked server in this test."));
		});
	}

	public string SetupToken()
	{
		_ = Server; // make sure the host has started, which is when the token is created
		return Services.GetRequiredService<SetupState>().Token
			?? throw new InvalidOperationException("Setup is already done.");
	}

	/// <summary>A client signed in as the server's admin, running first-run setup if needed.</summary>
	public async Task<HttpClient> AdminClientAsync()
	{
		await _setupLock.WaitAsync();
		try
		{
			if (_adminEmail is null)
			{
				var client = CreateClient();
				var email = $"admin-{Guid.NewGuid():N}@example.test";
				var response = await client.PostAsJsonAsync("/api/setup", new { token = SetupToken(), email, password = Password });
				if (response.StatusCode != HttpStatusCode.NoContent)
				{
					throw new InvalidOperationException($"Setup failed: {await response.Content.ReadAsStringAsync()}");
				}

				_adminEmail = email;
				return client;
			}
		}
		finally
		{
			_setupLock.Release();
		}

		return await SignInAsync(_adminEmail);
	}

	/// <summary>A newly registered, signed-in ordinary user.</summary>
	public async Task<HttpClient> UserClientAsync(string? email = null)
	{
		await AdminClientAsync();
		email ??= $"user-{Guid.NewGuid():N}@example.test";
		var client = CreateClient();
		var register = await client.PostAsJsonAsync("/api/auth/register", new { email, password = Password });
		if (register.StatusCode != HttpStatusCode.OK)
		{
			throw new InvalidOperationException($"Register failed: {await register.Content.ReadAsStringAsync()}");
		}

		return await SignInAsync(email);
	}

	public async Task<HttpClient> SignInAsync(string email, string password = Password)
	{
		var client = CreateClient();
		var login = await client.PostAsJsonAsync("/api/auth/login?useCookies=true", new { email, password });
		if (login.StatusCode != HttpStatusCode.OK)
		{
			throw new InvalidOperationException($"Login failed ({login.StatusCode}): {await login.Content.ReadAsStringAsync()}");
		}

		return client;
	}

	protected override void Dispose(bool disposing)
	{
		base.Dispose(disposing);
		File.Delete(_dbPath);
		if (Directory.Exists(_dbPath + "-voice"))
		{
			Directory.Delete(_dbPath + "-voice", recursive: true);
		}
	}
}
