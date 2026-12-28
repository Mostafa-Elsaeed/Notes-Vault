using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Admin;
using NotesVault.Api.Demo;
using NotesVault.Api.Peers;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Tests;

/// <summary>A server where anyone may try the app. Its clock can be put forward.</summary>
public sealed class DemoFactory : ApiFactory
{
	public sealed class Clock : TimeProvider
	{
		public TimeSpan Ahead { get; set; }

		public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + Ahead;
	}

	public Clock Time { get; } = new();

	public DemoFactory() => Settings["Features:Demo"] = "true";

	protected override void ConfigureWebHost(IWebHostBuilder builder)
	{
		base.ConfigureWebHost(builder);
		builder.ConfigureTestServices(services => services.AddSingleton<TimeProvider>(Time));
	}

	public async Task<HttpClient> DemoClientAsync()
	{
		await AdminClientAsync();
		var client = CreateClient();
		Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/demo", null)).StatusCode);
		return client;
	}

	public async Task<T> InDatabaseAsync<T>(Func<IServiceProvider, NotesDbContext, Task<T>> work)
	{
		await using var scope = Services.CreateAsyncScope();
		return await work(scope.ServiceProvider, scope.ServiceProvider.GetRequiredService<NotesDbContext>());
	}
}

public sealed class DemoTests : IDisposable
{
	private readonly DemoFactory _server = new();

	private record Me(string Email, bool IsAdmin, DateTime? DemoUntil, Dictionary<string, bool> Features);

	private record Options(bool Landing, bool Demo, bool NeedsSetup);

	public void Dispose() => _server.Dispose();

	private static async Task<string> VaultAsync(HttpClient client) =>
		$"/api/vaults/{Assert.Single((await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!).Id}";

	private static async Task<List<string>> PathsAsync(HttpClient client) =>
		(await client.GetFromJsonAsync<List<EntryStatDto>>($"{await VaultAsync(client)}/entries"))!.Select(e => e.Path).ToList();

	private Task<int> CountAsync() => _server.InDatabaseAsync((_, db) => db.Users.CountAsync(u => u.DemoUntil != null));

	[Fact]
	public async Task Every_visitor_gets_an_own_vault_with_examples()
	{
		var one = await _server.DemoClientAsync();
		var two = await _server.DemoClientAsync();
		var me = (await one.GetFromJsonAsync<Me>("/api/auth/me"))!;
		Assert.False(me.IsAdmin);
		Assert.InRange(me.DemoUntil!.Value - DateTime.UtcNow, TimeSpan.FromHours(23), TimeSpan.FromHours(24));

		var paths = await PathsAsync(one);
		Assert.Contains("Welcome.md", paths);
		Assert.Contains("Books/Dune.md", paths);
		Assert.Contains("Plan of the week.excalidraw", paths);
		Assert.Contains(".obsidian/supertags.json", paths);

		// The days in the examples are near today.
		var emma = (await one.GetFromJsonAsync<FileContentDto>($"{await VaultAsync(one)}/files?path=Books/Emma.md"))!;
		Assert.Contains($"finished: {DateTime.UtcNow.AddDays(-3):yyyy-MM-dd}", emma.Content);

		(await one.PutAsJsonAsync($"{await VaultAsync(one)}/files", new { path = "Mine.md", content = "x" })).EnsureSuccessStatusCode();
		Assert.DoesNotContain("Mine.md", await PathsAsync(two));
		Assert.Equal(HttpStatusCode.NotFound, (await two.GetAsync($"{await VaultAsync(one)}/entries")).StatusCode);
	}

	[Fact]
	public async Task There_is_no_demo_before_the_setup_or_when_it_is_off()
	{
		var visitor = _server.CreateClient();
		Assert.Equal(HttpStatusCode.Forbidden, (await visitor.PostAsync("/api/demo", null)).StatusCode);
		Assert.Equal(new Options(false, false, true), await visitor.GetFromJsonAsync<Options>("/api/auth/options"));

		var admin = await _server.AdminClientAsync();
		Assert.Equal(new Options(false, true, false), await visitor.GetFromJsonAsync<Options>("/api/auth/options"));

		foreach (var (id, on) in new[] { ("demo", false), ("landing", true) })
		{
			(await admin.PutAsJsonAsync($"/api/admin/features/{id}", new { on })).EnsureSuccessStatusCode();
		}

		Assert.Equal(HttpStatusCode.Forbidden, (await visitor.PostAsync("/api/demo", null)).StatusCode);
		Assert.Equal(new Options(true, false, false), await visitor.GetFromJsonAsync<Options>("/api/auth/options"));
	}

	[Fact]
	public async Task A_demo_cannot_reach_other_servers_or_publish_or_cost_money()
	{
		var demo = await _server.DemoClientAsync();
		var vault = await VaultAsync(demo);
		var features = (await demo.GetFromJsonAsync<Me>("/api/auth/me"))!.Features;
		Assert.Equal(Features.All.Where(f => !f.InDemo || f == Features.Landing).Select(f => f.Id), features.Where(f => !f.Value).Select(f => f.Key));

		HttpResponseMessage[] refused =
		[
			await demo.PutAsJsonAsync($"{vault}/shares", new { path = "Welcome.md" }),
			await demo.GetAsync($"{vault}/github"),
			await demo.GetAsync("/api/ai"),
			await demo.PostAsJsonAsync("/api/ai/chat", new { messages = new[] { new { role = "user", text = "Hi" } } }),
			await demo.PostAsJsonAsync("/api/mcp-keys", new { name = "x", vaultId = Guid.NewGuid() }),
			await demo.GetAsync("/api/voice"),
			await demo.PostAsJsonAsync("/api/clip/page", new { url = "https://example.com" }),
			await demo.GetAsync("/api/plugins/directory"),
			await demo.GetAsync($"{vault}/handwriting"),
			await demo.GetAsync("/api/admin/users"),
		];
		Assert.All(refused, r => Assert.True(r.StatusCode is HttpStatusCode.Forbidden, r.RequestMessage!.RequestUri + " " + r.StatusCode));

		// An ordinary account is not affected.
		Assert.Equal(HttpStatusCode.OK, (await (await _server.UserClientAsync()).GetAsync("/api/ai")).StatusCode);
	}

	[Fact]
	public async Task A_demo_has_little_room()
	{
		var demo = await _server.DemoClientAsync();
		var vault = await VaultAsync(demo);
		Task<HttpResponseMessage> UploadAsync(string path, long bytes) =>
			demo.PutAsync($"{vault}/raw?path={path}", new ByteArrayContent(new byte[bytes]));

		Assert.Equal(HttpStatusCode.OK, (await UploadAsync("a.bin", DemoLimitInterceptor.MaxBytes / 2)).StatusCode);
		var refused = await UploadAsync("b.bin", DemoLimitInterceptor.MaxBytes / 2);
		Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
		Assert.Contains("The demo is full", await refused.Content.ReadAsStringAsync());

		// Making a file larger counts as well; making room does not.
		Assert.Equal(HttpStatusCode.BadRequest, (await UploadAsync("a.bin", DemoLimitInterceptor.MaxBytes + 1)).StatusCode);
		Assert.Equal(HttpStatusCode.OK, (await UploadAsync("a.bin", 10)).StatusCode);
		Assert.Equal(HttpStatusCode.OK, (await UploadAsync("b.bin", DemoLimitInterceptor.MaxBytes / 2)).StatusCode);

		var user = await _server.UserClientAsync();
		var own = $"/api/vaults/{(await (await user.PostAsJsonAsync("/api/vaults", new { name = "V" })).Content.ReadFromJsonAsync<VaultDto>())!.Id}";
		(await user.PutAsync($"{own}/raw?path=a.bin", new ByteArrayContent(new byte[DemoLimitInterceptor.MaxBytes + 1]))).EnsureSuccessStatusCode();
	}

	[Fact]
	public async Task A_demo_is_deleted_after_a_day_and_other_servers_never_hear_of_it()
	{
		await _server.DemoClientAsync();
		var user = await _server.UserClientAsync();
		var kept = await (await user.PostAsJsonAsync("/api/vaults", new { name = "Kept" })).Content.ReadFromJsonAsync<VaultDto>();

		async Task<List<PeerItem>> SentAsync() => await _server.InDatabaseAsync(async (_, db) =>
		{
			var items = new List<PeerItem>();
			foreach (var table in Enum.GetValues<PeerTable>())
			{
				items.AddRange((await new PeerFeed(db).ReadAsync(table, 0, null, default)).Items);
			}

			return items;
		});
		void OnlyTheUser(List<PeerItem> sent)
		{
			Assert.DoesNotContain(sent, i => i.Email?.EndsWith("quanta.invalid") == true || i.Type is "entry" or "delete");
			Assert.Equal(kept!.Id, Assert.Single(sent, i => i.Type == "vault").Id);
		}

		OnlyTheUser(await SentAsync());

		_server.Time.Ahead = DemoAccounts.Lifetime + TimeSpan.FromMinutes(1);
		await _server.InDatabaseAsync(async (services, db) =>
		{
			await services.GetRequiredService<DemoAccounts>().PurgeAsync();
			Assert.Equal(kept!.Id, (await db.Vaults.SingleAsync()).Id);
			Assert.Equal(0, await db.Entries.CountAsync());
			return 0;
		});
		Assert.Equal(0, await CountAsync());
		OnlyTheUser(await SentAsync());
	}

	[Fact]
	public async Task When_all_places_are_taken_unused_demos_make_room()
	{
		await _server.AdminClientAsync();
		await _server.InDatabaseAsync(async (_, db) =>
		{
			db.Users.AddRange(Enumerable.Range(0, DemoAccounts.MaxAccounts).Select(i => new AppUser
			{
				Id = Guid.NewGuid(), UserName = $"d{i}", NormalizedUserName = $"D{i}", LastSeenAt = DateTime.UtcNow, DemoUntil = DateTime.UtcNow.AddHours(5),
			}));
			return await db.SaveChangesAsync();
		});
		var visitor = _server.CreateClient();
		Assert.Equal(HttpStatusCode.Conflict, (await visitor.PostAsync("/api/demo", null)).StatusCode);

		_server.Time.Ahead = DemoAccounts.IdleAfter + TimeSpan.FromMinutes(1);
		Assert.Equal(HttpStatusCode.NoContent, (await visitor.PostAsync("/api/demo", null)).StatusCode);
		Assert.Equal(1, await CountAsync());
	}

	[Fact]
	public async Task Demos_are_counted_apart_from_users()
	{
		await _server.DemoClientAsync();
		var admin = await _server.AdminClientAsync();
		var stats = (await admin.GetFromJsonAsync<AdminStatsDto>("/api/admin/stats"))!;
		Assert.Equal((1, 1), (stats.Users, stats.Demos));
		Assert.Single((await admin.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users"))!);
	}
}
