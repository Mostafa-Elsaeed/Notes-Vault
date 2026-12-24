using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Admin;
using NotesVault.Data;

namespace NotesVault.Tests;

public class SetupTests
{
	private record Options(bool AllowRegistration, bool NeedsSetup);

	private record Me(Guid Id, string Email, bool IsAdmin);

	[Fact]
	public async Task First_run_requires_the_setup_token_from_the_log()
	{
		using var factory = new ApiFactory();
		var client = factory.CreateClient();

		var options = await client.GetFromJsonAsync<Options>("/api/auth/options");
		Assert.True(options!.NeedsSetup);
		Assert.False(options.AllowRegistration);

		// Nobody can sign up before the admin exists.
		var register = await client.PostAsJsonAsync("/api/auth/register",
			new { email = "early@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.Forbidden, register.StatusCode);

		var wrong = await client.PostAsJsonAsync("/api/setup",
			new { token = "not-the-token", email = "admin@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);

		var token = factory.SetupToken();
		var ok = await client.PostAsJsonAsync("/api/setup",
			new { token, email = "admin@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);

		var me = await client.GetFromJsonAsync<Me>("/api/auth/me");
		Assert.True(me!.IsAdmin);
		Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin/stats")).StatusCode);

		// The token is single-use.
		var again = await client.PostAsJsonAsync("/api/setup",
			new { token, email = "other@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
		Assert.False((await client.GetFromJsonAsync<Options>("/api/auth/options"))!.NeedsSetup);
	}

	[Fact]
	public async Task Setup_can_make_an_existing_account_the_admin()
	{
		using var factory = new ApiFactory();
		var token = factory.SetupToken();
		using (var scope = factory.Services.CreateScope())
		{
			var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
			await users.CreateAsync(new AppUser { UserName = "old@example.test", Email = "old@example.test" }, ApiFactory.Password);
		}

		var client = factory.CreateClient();
		var badPassword = await client.PostAsJsonAsync("/api/setup",
			new { token, email = "old@example.test", password = "Wrong-password-1" });
		Assert.Equal(HttpStatusCode.BadRequest, badPassword.StatusCode);

		var ok = await client.PostAsJsonAsync("/api/setup",
			new { token, email = "old@example.test", password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
		Assert.True((await client.GetFromJsonAsync<Me>("/api/auth/me"))!.IsAdmin);
	}
}

public class AdminTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	private static async Task<AdminUserDto> FindUserAsync(HttpClient admin, string email) =>
		(await admin.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users", Json))!.Single(u => u.Email == email);

	[Fact]
	public async Task Only_admins_can_use_the_admin_api()
	{
		Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/api/admin/stats")).StatusCode);
		var user = await factory.UserClientAsync();
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/stats")).StatusCode);
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/users")).StatusCode);
	}

	[Fact]
	public async Task Stats_and_users_show_what_is_stored()
	{
		var admin = await factory.AdminClientAsync();
		var email = $"writer-{Guid.NewGuid():N}@example.test";
		var user = await factory.UserClientAsync(email);
		var vault = await (await user.PostAsJsonAsync("/api/vaults", new { name = "Notes" })).Content
			.ReadFromJsonAsync<JsonElement>();
		await user.PutAsJsonAsync($"/api/vaults/{vault.GetProperty("id")}/files", new { path = "a/b.md", content = "12345" });

		var stats = await admin.GetFromJsonAsync<AdminStatsDto>("/api/admin/stats", Json);
		Assert.True(stats!.Users >= 2);
		Assert.True(stats.Admins >= 1);
		Assert.True(stats.Files >= 1);
		Assert.True(stats.StorageBytes >= 5);
		Assert.Equal("Sqlite", stats.Database);

		var row = await FindUserAsync(admin, email);
		Assert.False(row.IsAdmin);
		Assert.Equal(1, row.Vaults);
		Assert.Equal(1, row.Files);
		Assert.Equal(5, row.StorageBytes);
		Assert.NotNull(row.CreatedAt);
	}

	[Fact]
	public async Task Disabled_users_cannot_sign_in_until_enabled_again()
	{
		var admin = await factory.AdminClientAsync();
		var email = $"disabled-{Guid.NewGuid():N}@example.test";
		await factory.UserClientAsync(email);
		var id = (await FindUserAsync(admin, email)).Id;

		(await admin.PatchAsJsonAsync($"/api/admin/users/{id}", new { isDisabled = true })).EnsureSuccessStatusCode();
		Assert.True((await FindUserAsync(admin, email)).IsDisabled);
		var login = await factory.CreateClient().PostAsJsonAsync("/api/auth/login?useCookies=true",
			new { email, password = ApiFactory.Password });
		Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);

		(await admin.PatchAsJsonAsync($"/api/admin/users/{id}", new { isDisabled = false })).EnsureSuccessStatusCode();
		await factory.SignInAsync(email);
	}

	[Fact]
	public async Task Admins_cannot_lock_themselves_out()
	{
		var admin = await factory.AdminClientAsync();
		var me = await admin.GetFromJsonAsync<JsonElement>("/api/auth/me");
		var id = me.GetProperty("id").GetGuid();

		Assert.Equal(HttpStatusCode.BadRequest,
			(await admin.PatchAsJsonAsync($"/api/admin/users/{id}", new { isAdmin = false })).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest,
			(await admin.PatchAsJsonAsync($"/api/admin/users/{id}", new { isDisabled = true })).StatusCode);
		Assert.Equal(HttpStatusCode.BadRequest, (await admin.DeleteAsync($"/api/admin/users/{id}")).StatusCode);
	}

	[Fact]
	public async Task Admin_can_promote_reset_password_and_delete_users()
	{
		var admin = await factory.AdminClientAsync();
		var email = $"managed-{Guid.NewGuid():N}@example.test";
		await factory.UserClientAsync(email);
		var id = (await FindUserAsync(admin, email)).Id;

		(await admin.PatchAsJsonAsync($"/api/admin/users/{id}", new { isAdmin = true })).EnsureSuccessStatusCode();
		Assert.True((await FindUserAsync(admin, email)).IsAdmin);

		const string newPassword = "An0ther-secret!";
		(await admin.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = newPassword }))
			.EnsureSuccessStatusCode();
		await factory.SignInAsync(email, newPassword);

		Assert.Equal(HttpStatusCode.BadRequest,
			(await admin.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "short" })).StatusCode);

		(await admin.DeleteAsync($"/api/admin/users/{id}")).EnsureSuccessStatusCode();
		var users = await admin.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users", Json);
		Assert.DoesNotContain(users!, u => u.Email == email);
	}

	[Fact]
	public async Task Admin_can_close_sign_ups()
	{
		var admin = await factory.AdminClientAsync();
		try
		{
			(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = false })).EnsureSuccessStatusCode();
			var register = await factory.CreateClient().PostAsJsonAsync("/api/auth/register",
				new { email = $"late-{Guid.NewGuid():N}@example.test", password = ApiFactory.Password });
			Assert.Equal(HttpStatusCode.Forbidden, register.StatusCode);
		}
		finally
		{
			(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true })).EnsureSuccessStatusCode();
		}
	}

	[Fact]
	public async Task Admins_can_add_users_even_when_sign_ups_are_closed()
	{
		var admin = await factory.AdminClientAsync();
		var email = $"added-{Guid.NewGuid():N}@example.test";
		var user = await factory.UserClientAsync();
		(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = false })).EnsureSuccessStatusCode();
		try
		{
			var create = await admin.PostAsJsonAsync("/api/admin/users", new { email, password = ApiFactory.Password, isAdmin = true });
			Assert.Equal(HttpStatusCode.OK, create.StatusCode);
			Assert.True((await FindUserAsync(admin, email)).IsAdmin);
			await factory.SignInAsync(email); // the new account can sign in right away

			var again = await admin.PostAsJsonAsync("/api/admin/users", new { email, password = ApiFactory.Password, isAdmin = false });
			Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
			var weak = await admin.PostAsJsonAsync("/api/admin/users", new { email = $"w-{email}", password = "short", isAdmin = false });
			Assert.Equal(HttpStatusCode.BadRequest, weak.StatusCode);

			var forbidden = await user.PostAsJsonAsync("/api/admin/users", new { email = $"x-{email}", password = ApiFactory.Password });
			Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
		}
		finally
		{
			(await admin.PutAsJsonAsync("/api/admin/settings", new { allowRegistration = true })).EnsureSuccessStatusCode();
		}
	}
}
