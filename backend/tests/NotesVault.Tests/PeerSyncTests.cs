using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotesVault.Api.Admin;
using NotesVault.Api.Peers;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Tests;

/// <summary>Two real servers, each with its own database: B links to A and drives the sync.</summary>
public sealed class PeerSyncTests : IAsyncLifetime
{
	private readonly ApiFactory _a = new();
	private readonly ApiFactory _b = new();
	private HttpClient _adminA = null!;
	private HttpClient _adminB = null!;
	private Guid _linkId;

	/// <summary>The largest request that the web proxy in front of A lets through, in bytes.</summary>
	private int _maxRequest = int.MaxValue;

	public PeerSyncTests()
	{
		_b.PeerHandler = () => new WebProxy(_a.Server.CreateHandler(), () => _maxRequest);
	}

	public async Task InitializeAsync()
	{
		_adminA = await _a.AdminClientAsync();
		_adminB = await _b.AdminClientAsync();
		var key = await (await _adminA.PostAsJsonAsync("/api/admin/peers/keys", new { name = "Server B" }))
			.Content.ReadFromJsonAsync<CreatedKeyDto>();
		var connect = await _adminB.PostAsJsonAsync("/api/admin/peers/connect",
			new { url = "http://server-a.test", key = key!.Key, intervalMinutes = 0 });
		Assert.True(connect.StatusCode == HttpStatusCode.OK, await connect.Content.ReadAsStringAsync());
		_linkId = (await connect.Content.ReadFromJsonAsync<PeerLinkDto>())!.Id;
	}

	public Task DisposeAsync()
	{
		_a.Dispose();
		_b.Dispose();
		return Task.CompletedTask;
	}

	private async Task<PeerSyncResult> SyncAsync()
	{
		var response = await _adminB.PostAsync($"/api/admin/peers/{_linkId}/sync", null);
		Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
		return (await response.Content.ReadFromJsonAsync<PeerSyncResult>())!;
	}

	private static async Task<VaultDto> VaultAsync(HttpClient client, string name = "Notes")
	{
		var vaults = (await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!;
		if (vaults.FirstOrDefault(v => v.Name == name) is { } existing)
		{
			return existing;
		}

		var response = await client.PostAsJsonAsync("/api/vaults", new { name });
		return (await response.Content.ReadFromJsonAsync<VaultDto>())!;
	}

	private static Task Write(HttpClient client, Guid vaultId, string path, string content) =>
		client.PutAsJsonAsync($"/api/vaults/{vaultId}/files", new { path, content });

	private static async Task<string?> Read(HttpClient client, Guid vaultId, string path)
	{
		var response = await client.GetAsync($"/api/vaults/{vaultId}/files?path={Uri.EscapeDataString(path)}");
		return response.IsSuccessStatusCode ? (await response.Content.ReadFromJsonAsync<FileContentDto>())!.Content : null;
	}

	private static async Task<List<string>> Files(HttpClient client, Guid vaultId) =>
		(await client.GetFromJsonAsync<List<EntryStatDto>>($"/api/vaults/{vaultId}/entries"))!
		.Where(e => e.Kind == "file").Select(e => e.Path).Order().ToList();

	[Theory]
	[InlineData("hello")]
	[InlineData("apply")]
	[InlineData("finish")]
	[InlineData("news")]
	public async Task The_key_is_checked_before_anything_that_was_sent_is_read(string address)
	{
		// Only somebody who reads it would notice that this is not JSON.
		static StringContent Broken() => new("{", System.Text.Encoding.UTF8, "application/json");
		using var stranger = _a.CreateClient();

		Assert.Equal(HttpStatusCode.Unauthorized, (await stranger.PostAsync($"/api/peer/{address}", Broken())).StatusCode);

		var key = await (await _adminA.PostAsJsonAsync("/api/admin/peers/keys", new { name = "Server C" })).Content.ReadFromJsonAsync<CreatedKeyDto>();
		stranger.DefaultRequestHeaders.Authorization = new("Bearer", key!.Key);
		Assert.Equal(HttpStatusCode.BadRequest, (await stranger.PostAsync($"/api/peer/{address}", Broken())).StatusCode);
	}

	[Fact]
	public async Task Linking_needs_an_admin_and_a_valid_key()
	{
		var user = await _b.UserClientAsync();
		Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/admin/peers")).StatusCode);

		var wrong = await _adminB.PostAsJsonAsync("/api/admin/peers/connect", new { url = "http://server-a.test", key = "nvp_wrong" });
		Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
		Assert.Contains("key", await wrong.Content.ReadAsStringAsync());

		var anonymous = _a.CreateClient();
		Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/peer/changes?table=Users&since=0")).StatusCode);

		// Both ends list the link; the key is never shown again.
		var overviewA = await _adminA.GetFromJsonAsync<PeerOverviewDto>("/api/admin/peers");
		var incoming = Assert.Single(overviewA!.Links);
		Assert.Equal("incoming", incoming.Direction);
		var overviewB = await _adminB.GetFromJsonAsync<PeerOverviewDto>("/api/admin/peers");
		var outgoing = Assert.Single(overviewB!.Links);
		Assert.Equal("outgoing", outgoing.Direction);
		Assert.DoesNotContain("nvp_", await _adminA.GetStringAsync("/api/admin/peers"));

		// The link can be removed from either end.
		Assert.Equal(HttpStatusCode.NoContent, (await _adminA.DeleteAsync($"/api/admin/peers/{incoming.Id}")).StatusCode);
		var sync = await _adminB.PostAsync($"/api/admin/peers/{_linkId}/sync", null);
		Assert.Equal(HttpStatusCode.BadRequest, sync.StatusCode);
	}

	[Fact]
	public async Task Locking_a_folder_deletes_its_readable_versions_on_the_other_server_too()
	{
		var email = $"eve-{Guid.NewGuid():N}@example.test";
		var a = await _a.UserClientAsync(email);
		var vault = await VaultAsync(a);
		await Write(a, vault.Id, "Private/Diary.md", "one");
		await SyncAsync();
		await Write(a, vault.Id, "Private/Diary.md", "two");
		await SyncAsync();
		var b = await _b.SignInAsync(email);
		var revisions = $"/api/vaults/{vault.Id}/revisions?path=Private/Diary.md";
		Assert.NotEmpty((await b.GetFromJsonAsync<List<RevisionDto>>(revisions))!);

		var secret = "nvlock1:" + Convert.ToBase64String(new byte[60]);
		await Write(a, vault.Id, "Private/.locked.json", "{}");
		await Write(a, vault.Id, "Private/Diary.md", secret);
		await SyncAsync();
		Assert.Equal(secret, await Read(b, vault.Id, "Private/Diary.md"));
		Assert.Empty((await b.GetFromJsonAsync<List<RevisionDto>>(revisions))!);
		await Write(b, vault.Id, "Private/Diary.md", "readable");
		Assert.Equal(secret, await Read(b, vault.Id, "Private/Diary.md"));
	}

	[Fact]
	public async Task Accounts_vaults_and_notes_flow_both_ways()
	{
		var email = $"ann-{Guid.NewGuid():N}@example.test";
		var annA = await _a.UserClientAsync(email);
		var vault = await VaultAsync(annA);
		await Write(annA, vault.Id, "Projects/Plan.md", "# Plan\nfrom A");
		await annA.PutAsync($"/api/vaults/{vault.Id}/raw?path=img.png", new ByteArrayContent([137, 80, 78, 71, 0, 1, 2]));

		var first = await SyncAsync();
		Assert.True(first.Received > 0);

		// The account works on B with the same password, with the same vault and files.
		var annB = await _b.SignInAsync(email);
		var vaultB = Assert.Single((await annB.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!);
		Assert.Equal(vault.Id, vaultB.Id);
		Assert.Equal("# Plan\nfrom A", await Read(annB, vault.Id, "Projects/Plan.md"));
		Assert.Equal(new byte[] { 137, 80, 78, 71, 0, 1, 2 }, await annB.GetByteArrayAsync($"/api/vaults/{vault.Id}/raw?path=img.png"));

		// Changes made on B reach A.
		await Write(annB, vault.Id, "Projects/Plan.md", "# Plan\nedited on B");
		await Write(annB, vault.Id, "New on B.md", "hello");
		await annB.PostAsJsonAsync($"/api/vaults/{vault.Id}/rename", new { from = "img.png", to = "Assets/img.png" });
		var second = await SyncAsync();
		Assert.True(second.Sent > 0);
		Assert.Equal("# Plan\nedited on B", await Read(annA, vault.Id, "Projects/Plan.md"));
		Assert.Equal("hello", await Read(annA, vault.Id, "New on B.md"));
		Assert.Equal(["Assets/img.png", "New on B.md", "Projects/Plan.md"], await Files(annA, vault.Id));

		// Nothing bounces back and forth.
		Assert.Equal("Already up to date", (await SyncAsync()).Message);
	}

	private static Task Arrange(HttpClient client, params Guid[] ids) => client.PutAsJsonAsync("/api/vaults/order", new { ids });

	private static async Task<string> Names(HttpClient client) =>
		string.Join(" ", (await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Select(v => v.Name));

	[Fact]
	public async Task The_order_of_the_vaults_is_the_same_on_both_servers()
	{
		var email = $"order-{Guid.NewGuid():N}@example.test";
		var onA = await _a.UserClientAsync(email);
		var (x, y, z) = ((await VaultAsync(onA, "X")).Id, (await VaultAsync(onA, "Y")).Id, (await VaultAsync(onA, "Z")).Id);
		await Arrange(onA, z, x, y);
		await SyncAsync();
		var onB = await _b.SignInAsync(email);
		Assert.Equal("Z X Y", await Names(onB));

		// Right after a sync, which reads the last changes of the other server again.
		await Arrange(onB, y, z, x);
		await onB.PatchAsJsonAsync($"/api/vaults/{x}", new { name = "New" });
		await SyncAsync();
		Assert.Equal("Y Z New", await Names(onA));
		Assert.Equal("Y Z New", await Names(onB));

		await Arrange(onA, x, y, z);
		await SyncAsync();
		Assert.Equal("New Y Z", await Names(onB));
		Assert.Equal("Already up to date", (await SyncAsync()).Message);
	}

	[Fact]
	public async Task A_note_changed_on_both_servers_keeps_both_versions()
	{
		var email = $"cat-{Guid.NewGuid():N}@example.test";
		var catA = await _a.UserClientAsync(email);
		var vault = await VaultAsync(catA);
		await Write(catA, vault.Id, "Shared.md", "original");
		await SyncAsync();
		var catB = await _b.SignInAsync(email);

		await Write(catA, vault.Id, "Shared.md", "changed on A");
		await Write(catB, vault.Id, "Shared.md", "changed on B");
		var result = await SyncAsync();
		Assert.Equal(1, result.Conflicts);
		await SyncAsync();

		foreach (var client in new[] { catA, catB })
		{
			var files = await Files(client, vault.Id);
			Assert.Equal(2, files.Count);
			Assert.Equal("changed on B", await Read(client, vault.Id, "Shared.md"));
			var copy = Assert.Single(files, f => f.StartsWith("Shared (conflict ", StringComparison.Ordinal));
			Assert.Equal("changed on A", await Read(client, vault.Id, copy));
		}
	}

	[Fact]
	public async Task Deletions_sync_but_an_edit_wins_over_a_delete()
	{
		var email = $"dan-{Guid.NewGuid():N}@example.test";
		var danA = await _a.UserClientAsync(email);
		var vault = await VaultAsync(danA);
		await Write(danA, vault.Id, "Gone.md", "bye");
		await Write(danA, vault.Id, "Folder/Kept.md", "v1");
		await SyncAsync();
		var danB = await _b.SignInAsync(email);

		await danA.DeleteAsync($"/api/vaults/{vault.Id}/entries?path=Gone.md");
		await danA.DeleteAsync($"/api/vaults/{vault.Id}/entries?path=Folder");
		await Write(danB, vault.Id, "Folder/Kept.md", "v2 edited on B");
		await SyncAsync();
		await SyncAsync();

		foreach (var client in new[] { danA, danB })
		{
			Assert.Equal(["Folder/Kept.md"], await Files(client, vault.Id));
			Assert.Equal("v2 edited on B", await Read(client, vault.Id, "Folder/Kept.md"));
		}

		// Deleting a whole vault on B removes it on A.
		Assert.Equal(HttpStatusCode.NoContent, (await danB.DeleteAsync($"/api/vaults/{vault.Id}")).StatusCode);
		var last = await SyncAsync();
		Assert.True(last.Sent > 0, last.Message + " | " + string.Join("; ", last.Warnings));
		Assert.Empty((await danA.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!);
	}

	[Fact]
	public async Task The_same_email_on_both_servers_becomes_one_account()
	{
		var email = $"eve-{Guid.NewGuid():N}@example.test";
		var eveA = await _a.UserClientAsync(email);
		var eveB = await _b.UserClientAsync(email);
		var work = await VaultAsync(eveA, "Work");
		var home = await VaultAsync(eveB, "Home");
		await Write(eveA, work.Id, "a.md", "from A");
		await Write(eveB, home.Id, "b.md", "from B");
		await SyncAsync();

		foreach (var client in new[] { eveA, eveB })
		{
			var names = (await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!.Select(v => v.Name).Order();
			Assert.Equal(["Home", "Work"], names);
		}

		Assert.Equal("from B", await Read(eveA, home.Id, "b.md"));
		Assert.Equal("from A", await Read(eveB, work.Id, "a.md"));
	}

	[Fact]
	public async Task Linking_does_not_sign_anyone_out_and_says_whose_password_counts()
	{
		var email = $"kim-{Guid.NewGuid():N}@example.test";
		foreach (var (server, password) in new[] { (_a, "First-pass1!"), (_b, "Second-pass2!") })
		{
			(await server.CreateClient().PostAsJsonAsync("/api/auth/register", new { email, password })).EnsureSuccessStatusCode();
		}

		var before = await StampAsync(_b, email);
		var beforeA = await StampAsync(_a, email);
		Assert.Equal([email], (await SyncAsync()).Accounts);
		Assert.Empty((await SyncAsync()).Accounts);
		// Sessions are checked against the stamp every minute.
		Assert.Equal(before, await StampAsync(_b, email));
		Assert.Equal(beforeA, await StampAsync(_a, email));
		Assert.Equal(HttpStatusCode.OK, await LoginAsync(_b, email, "First-pass1!"));
		Assert.Equal(HttpStatusCode.Unauthorized, await LoginAsync(_b, email, "Second-pass2!"));

		// A password that is really changed still ends the sessions on the other server.
		var id = (await _adminA.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users"))!.Single(u => u.Email == email).Id;
		(await _adminA.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "Third-pass3!" })).EnsureSuccessStatusCode();
		await SyncAsync();
		Assert.NotEqual(before, await StampAsync(_b, email));
		Assert.Equal(HttpStatusCode.OK, await LoginAsync(_b, email, "Third-pass3!"));
	}

	[Fact]
	public async Task A_password_changed_right_after_a_sync_is_kept()
	{
		var email = $"new-{Guid.NewGuid():N}@example.test";
		(await _a.CreateClient().PostAsJsonAsync("/api/auth/register", new { email, password = "First-pass1!" })).EnsureSuccessStatusCode();
		await SyncAsync();
		var id = (await _adminB.GetFromJsonAsync<List<AdminUserDto>>("/api/admin/users"))!.Single(u => u.Email == email).Id;

		// The sync reads the last changes of the other server again, and there it is still the old one.
		(await _adminB.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "Second-pass2!" })).EnsureSuccessStatusCode();
		await SyncAsync();
		foreach (var server in new[] { _a, _b })
		{
			Assert.Equal(HttpStatusCode.OK, await LoginAsync(server, email, "Second-pass2!"));
			Assert.Equal(HttpStatusCode.Unauthorized, await LoginAsync(server, email, "First-pass1!"));
		}

		// The other way, too, and one that was changed on both is the same on both.
		(await _adminA.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "Third-pass3!" })).EnsureSuccessStatusCode();
		await SyncAsync();
		Assert.Equal(HttpStatusCode.OK, await LoginAsync(_b, email, "Third-pass3!"));
		(await _adminB.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "Fourth-pass4!" })).EnsureSuccessStatusCode();
		(await _adminA.PostAsJsonAsync($"/api/admin/users/{id}/password", new { password = "Fifth-pass5!" })).EnsureSuccessStatusCode();
		await SyncAsync();
		await SyncAsync();
		Assert.Equal(await LoginAsync(_a, email, "Fifth-pass5!"), await LoginAsync(_b, email, "Fifth-pass5!"));
	}

	private static async Task<string?> StampAsync(ApiFactory server, string email)
	{
		await using var scope = server.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<NotesDbContext>();
		return await db.Users.Where(u => u.Email == email).Select(u => u.SecurityStamp).SingleAsync();
	}

	private static async Task<HttpStatusCode> LoginAsync(ApiFactory server, string email, string password) =>
		(await server.CreateClient().PostAsJsonAsync("/api/auth/login?useCookies=true", new { email, password })).StatusCode;

	[Fact]
	public async Task A_sync_can_run_apart_from_the_request_that_started_it()
	{
		var user = await _a.UserClientAsync($"lea-{Guid.NewGuid():N}@example.test");
		await Write(user, (await VaultAsync(user)).Id, "a.md", "hello");

		var path = $"/api/admin/peers/{_linkId}/sync";
		Assert.False((await _adminB.GetFromJsonAsync<PeerSyncStatus>($"{path}/status"))!.Running);
		Assert.Equal(HttpStatusCode.Accepted, (await _adminB.PostAsync($"{path}/start", null)).StatusCode);
		var status = await DoneAsync(path);
		Assert.Null(status.Error);
		Assert.True(status.Result!.Received >= 3, status.Result.Message);

		// Whatever goes wrong is told, too.
		await _adminA.PutAsJsonAsync("/api/admin/features/peers", new { on = false });
		await _adminB.PostAsync($"{path}/start", null);
		Assert.Contains("turned off", (await DoneAsync(path)).Error);
	}

	private async Task<PeerSyncStatus> DoneAsync(string path)
	{
		for (var i = 0; i < 200; i++)
		{
			var status = (await _adminB.GetFromJsonAsync<PeerSyncStatus>($"{path}/status"))!;
			if (!status.Running)
			{
				return status;
			}

			await Task.Delay(50);
		}

		throw new TimeoutException();
	}

	[Fact]
	public async Task Both_servers_share_the_sync_time_and_either_can_start_a_sync()
	{
		var incoming = (await LinksAsync(_adminA)).Single();
		var pathA = $"/api/admin/peers/{incoming.Id}";
		Assert.False(incoming.CanSteer); // B has not asked for news yet
		await _adminB.PatchAsJsonAsync($"/api/admin/peers/{_linkId}", new { intervalMinutes = 60 });
		Assert.False(await AskNewsAsync());
		incoming = (await LinksAsync(_adminA)).Single();
		Assert.True(incoming.CanSteer);
		Assert.Equal(60, incoming.IntervalMinutes);

		// Changed on A: B takes it over, and it stays that way.
		await _adminA.PatchAsJsonAsync(pathA, new { intervalMinutes = 5 });
		Assert.Equal(5, (await LinksAsync(_adminA)).Single().IntervalMinutes);
		await AskNewsAsync();
		Assert.Equal(5, (await LinksAsync(_adminB)).Single().IntervalMinutes);
		await _adminB.PatchAsJsonAsync($"/api/admin/peers/{_linkId}", new { intervalMinutes = 15 });
		await AskNewsAsync();
		Assert.Equal(15, (await LinksAsync(_adminA)).Single().IntervalMinutes);

		// A asks for a sync, and hears what came of it from its own point of view.
		var user = await _b.UserClientAsync($"noa-{Guid.NewGuid():N}@example.test");
		await Write(user, (await VaultAsync(user)).Id, "a.md", "hello");
		await _adminA.PostAsync($"{pathA}/sync/start", null);
		Assert.True((await _adminA.GetFromJsonAsync<PeerSyncStatus>($"{pathA}/sync/status"))!.Running);
		Assert.True(await AskNewsAsync());
		var status = (await _adminA.GetFromJsonAsync<PeerSyncStatus>($"{pathA}/sync/status"))!;
		Assert.False(status.Running);
		Assert.True(status.Result!.Received >= 3, status.Error ?? status.Result.Message);
		Assert.Equal(1, status.Result.Sent); // the admin account of A
		Assert.Contains("received", (await LinksAsync(_adminA)).Single().LastMessage);
		Assert.False(await AskNewsAsync()); // only once
	}

	[Fact]
	public async Task Without_the_other_server_there_is_no_news()
	{
		await _adminA.PutAsJsonAsync("/api/admin/features/peers", new { on = false });
		Assert.False(await AskNewsAsync());
		Assert.Equal(HttpStatusCode.Unauthorized, (await _b.CreateClient().PostAsJsonAsync("/api/peer/news", new { intervalMinutes = 1 })).StatusCode);
	}

	[Fact]
	public void A_request_that_nobody_takes_ends_with_an_explanation()
	{
		var clock = new Clock();
		var requests = new PeerRequests(clock);
		var link = Guid.NewGuid();
		Assert.True(requests.Ask(link).Running);
		clock.Now += TimeSpan.FromMinutes(2);
		Assert.Contains("does not answer", requests.Status(link).Error);

		// It comes back, takes the next one, and is interrupted during the sync.
		requests.Ask(link);
		Assert.True(requests.Take(link, new PeerNewsRequest(5)).Sync);
		clock.Now += TimeSpan.FromMinutes(5);
		Assert.True(requests.Status(link).Running && requests.Listens(link));
		Assert.False(requests.Take(link, new PeerNewsRequest(5)).Sync);
		Assert.Contains("interrupted", requests.Status(link).Error);
	}

	private sealed class Clock : TimeProvider
	{
		public DateTimeOffset Now { get; set; } = DateTimeOffset.UnixEpoch.AddYears(50);
		public override DateTimeOffset GetUtcNow() => Now;
	}

	private static async Task<List<PeerLinkDto>> LinksAsync(HttpClient admin) =>
		(await admin.GetFromJsonAsync<PeerOverviewDto>("/api/admin/peers"))!.Links;

	private async Task<bool> AskNewsAsync()
	{
		await using var scope = _b.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<PeerSyncService>().AskNewsAsync(_linkId, default);
	}

	[Fact]
	public async Task A_web_proxy_that_refuses_large_requests_only_holds_back_what_is_too_large()
	{
		_maxRequest = 20_000;
		var email = $"max-{Guid.NewGuid():N}@example.test";
		var user = await _b.UserClientAsync(email);
		var vault = await VaultAsync(user);
		for (var i = 0; i < 6; i++)
		{
			await Write(user, vault.Id, $"n{i}.md", new string('x', 8_000));
		}

		await Write(user, vault.Id, "big.md", new string('x', 40_000));
		var result = await SyncAsync();
		Assert.Contains("too large", Assert.Single(result.Warnings));
		var there = await _a.SignInAsync(email);
		Assert.Equal(["n0.md", "n1.md", "n2.md", "n3.md", "n4.md", "n5.md"], await Files(there, vault.Id));
	}

	private sealed class WebProxy(HttpMessageHandler inner, Func<int> max) : DelegatingHandler(inner)
	{
		protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
		{
			var size = request.Content is null ? 0 : (await request.Content.ReadAsByteArrayAsync(ct)).Length;
			return size > max() ? new HttpResponseMessage(HttpStatusCode.RequestEntityTooLarge) : await base.SendAsync(request, ct);
		}
	}

	[Fact]
	public async Task Two_new_files_with_the_same_name_both_survive()
	{
		var email = $"fay-{Guid.NewGuid():N}@example.test";
		var fayA = await _a.UserClientAsync(email);
		var vault = await VaultAsync(fayA);
		await SyncAsync();
		var fayB = await _b.SignInAsync(email);

		await Write(fayA, vault.Id, "Daily/Today.md", "A's day");
		await Write(fayB, vault.Id, "Daily/Today.md", "B's day");
		await SyncAsync();
		await SyncAsync();

		var filesA = await Files(fayA, vault.Id);
		Assert.Equal(filesA, await Files(fayB, vault.Id));
		Assert.Equal(["Daily/Today (2).md", "Daily/Today.md"], filesA);
		var contents = new[] { await Read(fayA, vault.Id, filesA[0]), await Read(fayA, vault.Id, filesA[1]) }.Order();
		Assert.Equal(["A's day", "B's day"], contents);
		Assert.Equal(await Read(fayA, vault.Id, "Daily/Today.md"), await Read(fayB, vault.Id, "Daily/Today.md"));
	}

	[Fact]
	public async Task Two_vaults_with_the_same_name_settle_on_one_name_each()
	{
		var email = $"gus-{Guid.NewGuid():N}@example.test";
		var gusA = await _a.UserClientAsync(email);
		var gusB = await _b.UserClientAsync(email);
		var onA = await VaultAsync(gusA, "My Vault");
		var onB = await VaultAsync(gusB, "My Vault");
		await SyncAsync();
		await SyncAsync();
		Assert.Equal("Already up to date", (await SyncAsync()).Message);

		var keeper = onA.Id.CompareTo(onB.Id) < 0 ? onA.Id : onB.Id;
		foreach (var client in new[] { gusA, gusB })
		{
			var vaults = (await client.GetFromJsonAsync<List<VaultDto>>("/api/vaults"))!;
			Assert.Equal(2, vaults.Count);
			Assert.Equal("My Vault", vaults.Single(v => v.Id == keeper).Name);
			Assert.Equal("My Vault (2)", vaults.Single(v => v.Id != keeper).Name);
		}
	}

	[Fact]
	public async Task Server_sync_can_be_switched_off_and_on_without_losing_links()
	{
		var off = new { allowRegistration = true, gitHubSyncEnabled = true, peerSyncEnabled = false };
		var on = new { allowRegistration = true, gitHubSyncEnabled = true, peerSyncEnabled = true };

		// Off on the server that runs the sync.
		(await _adminB.PutAsJsonAsync("/api/admin/settings", off)).EnsureSuccessStatusCode();
		var blocked = await _adminB.PostAsync($"/api/admin/peers/{_linkId}/sync", null);
		Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);
		Assert.Contains("turned off", await blocked.Content.ReadAsStringAsync());
		(await _adminB.PutAsJsonAsync("/api/admin/settings", on)).EnsureSuccessStatusCode();

		// Off on the server that issued the key: it turns the other server away, and keeps the key.
		(await _adminA.PutAsJsonAsync("/api/admin/settings", off)).EnsureSuccessStatusCode();
		var refused = await _adminB.PostAsync($"/api/admin/peers/{_linkId}/sync", null);
		Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
		Assert.Contains("turned off on this server", await refused.Content.ReadAsStringAsync());
		Assert.Single((await _adminA.GetFromJsonAsync<PeerOverviewDto>("/api/admin/peers"))!.Links);

		(await _adminA.PutAsJsonAsync("/api/admin/settings", on)).EnsureSuccessStatusCode();
		await SyncAsync();
	}
}
