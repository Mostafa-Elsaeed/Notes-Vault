using System.Net;
using System.Net.Http.Json;

namespace NotesVault.Tests;

/// <summary>The sign-in endpoints are rate-limited, so nobody can make endless accounts or guess passwords freely.</summary>
public class AuthRateLimitTests
{
	[Fact]
	public async Task Too_many_registrations_a_minute_are_refused()
	{
		using var factory = new ApiFactory();
		factory.Settings["Auth:RegistrationsPerMinute"] = "3";
		await factory.AdminClientAsync(); // sets up the server so that registration is open
		var client = factory.CreateClient();

		for (var i = 0; i < 3; i++)
		{
			var ok = await client.PostAsJsonAsync("/api/auth/register",
				new { email = $"rate-{i}-{Guid.NewGuid():N}@example.test", password = ApiFactory.Password });
			Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
		}

		var blocked = await client.PostAsJsonAsync("/api/auth/register",
			new { email = $"rate-over-{Guid.NewGuid():N}@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
	}

	[Fact]
	public async Task Too_many_sign_in_attempts_a_minute_are_refused()
	{
		using var factory = new ApiFactory();
		factory.Settings["Auth:SignInsPerMinutePerCaller"] = "3";
		await factory.AdminClientAsync(); // opens registration; does not sign in, so the caller's count starts at zero
		var client = factory.CreateClient();
		Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/register",
			new { email = "someone@example.test", password = ApiFactory.Password })).StatusCode);

		for (var i = 0; i < 3; i++)
		{
			var tried = await client.PostAsJsonAsync("/api/auth/login?useCookies=true",
				new { email = "someone@example.test", password = "wrong-pass1!" });
			Assert.Equal(HttpStatusCode.Unauthorized, tried.StatusCode);
		}

		var blocked = await client.PostAsJsonAsync("/api/auth/login?useCookies=true",
			new { email = "someone@example.test", password = "wrong-pass1!" });
		Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
	}

	[Fact]
	public async Task A_signed_in_user_is_not_blocked_by_the_registration_limit()
	{
		using var factory = new ApiFactory();
		factory.Settings["Auth:RegistrationsPerMinute"] = "1";
		factory.Settings["Auth:CallsPerMinutePerUser"] = "100";
		var client = await factory.UserClientAsync();

		// Several ordinary signed-in calls keep working while registration is capped hard.
		for (var i = 0; i < 5; i++)
		{
			Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);
		}
	}
}
