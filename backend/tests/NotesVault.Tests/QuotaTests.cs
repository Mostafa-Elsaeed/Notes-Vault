using System.Net;
using System.Net.Http.Json;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;

namespace NotesVault.Tests;

public class QuotaTests
{
	private static async Task<Guid> VaultAsync(HttpClient client)
	{
		var vault = await (await client.PostAsJsonAsync("/api/vaults", new { name = "Main" })).Content.ReadFromJsonAsync<VaultDto>();
		return vault!.Id;
	}

	private static Task<HttpResponseMessage> WriteAsync(HttpClient client, Guid vault, string path, int bytes) =>
		client.PutAsJsonAsync($"/api/vaults/{vault}/files", new { path, content = new string('x', bytes) });

	private static async Task<Guid> IdOfAsync(HttpClient admin, string email)
	{
		var users = await admin.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users");
		return users!.Single(u => u.Email == email).Id;
	}

	[Fact]
	public async Task A_write_past_the_server_default_is_refused_but_a_small_one_is_kept()
	{
		using var factory = new ApiFactory { Settings = { ["Quota:DefaultBytes"] = "200" } };
		var user = await factory.UserClientAsync();
		var vault = await VaultAsync(user);

		Assert.Equal(HttpStatusCode.OK, (await WriteAsync(user, vault, "small.md", 50)).StatusCode);
		var over = await WriteAsync(user, vault, "big.md", 300);
		Assert.False(over.IsSuccessStatusCode);
	}

	[Fact]
	public async Task With_no_limit_anything_is_kept()
	{
		using var factory = new ApiFactory();
		var user = await factory.UserClientAsync();
		var vault = await VaultAsync(user);

		Assert.Equal(HttpStatusCode.OK, (await WriteAsync(user, vault, "big.md", 5000)).StatusCode);
	}

	[Fact]
	public async Task A_users_own_limit_overrides_the_default()
	{
		using var factory = new ApiFactory { Settings = { ["Quota:DefaultBytes"] = "200" } };
		var email = $"quota-{Guid.NewGuid():N}@example.test";
		var user = await factory.UserClientAsync(email);
		var vault = await VaultAsync(user);
		var admin = await factory.AdminClientAsync();
		var id = await IdOfAsync(admin, email);

		// 0 means no limit, even though the server default would refuse this.
		Assert.Equal(HttpStatusCode.NoContent,
			(await admin.PutAsJsonAsync($"/api/admin/users/{id}/quota", new { bytes = 0 })).StatusCode);
		Assert.Equal(HttpStatusCode.OK, (await WriteAsync(user, vault, "big.md", 300)).StatusCode);
	}

	[Fact]
	public async Task An_admin_can_limit_one_user_when_there_is_no_default()
	{
		using var factory = new ApiFactory();
		var email = $"quota-{Guid.NewGuid():N}@example.test";
		var user = await factory.UserClientAsync(email);
		var vault = await VaultAsync(user);
		var admin = await factory.AdminClientAsync();
		var id = await IdOfAsync(admin, email);

		await admin.PutAsJsonAsync($"/api/admin/users/{id}/quota", new { bytes = 100 });
		Assert.False((await WriteAsync(user, vault, "big.md", 300)).IsSuccessStatusCode);

		// Clearing it (null) falls back to the default, which is no limit here.
		await admin.PutAsJsonAsync($"/api/admin/users/{id}/quota", new { bytes = (long?)null });
		Assert.Equal(HttpStatusCode.OK, (await WriteAsync(user, vault, "big.md", 300)).StatusCode);
	}

	[Fact]
	public async Task The_server_default_round_trips_through_the_settings()
	{
		using var factory = new ApiFactory();
		var admin = await factory.AdminClientAsync();

		await admin.PutAsJsonAsync("/api/admin/settings", new ServerSettingsDto(AllowRegistration: true, StorageQuotaBytes: 500));
		var got = await admin.GetFromJsonAsync<ServerSettingsDto>("/api/admin/settings");
		Assert.Equal(500, got!.StorageQuotaBytes);
	}

	[Fact]
	public async Task Storage_reports_the_total_the_limit_and_the_size_of_each_vault()
	{
		using var factory = new ApiFactory { Settings = { ["Quota:DefaultBytes"] = "200" } };
		var user = await factory.UserClientAsync();
		var first = await VaultAsync(user);
		var second = await (await user.PostAsJsonAsync("/api/vaults", new { name = "Other" })).Content.ReadFromJsonAsync<VaultDto>();
		await WriteAsync(user, first, "a.md", 50);
		await WriteAsync(user, second!.Id, "b.md", 70);

		var storage = await user.GetFromJsonAsync<StorageDto>("/api/auth/storage");

		Assert.Equal(200, storage!.LimitBytes);
		Assert.Equal(2, storage.Vaults.Count);
		Assert.Equal(storage.Vaults.Sum(v => v.Bytes), storage.UsedBytes);
		Assert.True(storage.Vaults.Single(v => v.Id == first).Bytes >= 50);
		Assert.True(storage.Vaults.Single(v => v.Id == second.Id).Bytes >= 70);
	}

	[Fact]
	public async Task Storage_reports_no_limit_as_zero()
	{
		using var factory = new ApiFactory();
		var user = await factory.UserClientAsync();

		var storage = await user.GetFromJsonAsync<StorageDto>("/api/auth/storage");

		Assert.Equal(0, storage!.LimitBytes);
	}

	private sealed record StorageDto(long UsedBytes, long LimitBytes, List<VaultSizeDto> Vaults);

	private sealed record VaultSizeDto(Guid Id, long Bytes);
}
