using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Admin;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

public class PeerException(string message) : Exception(message);

/// <summary>
/// Server-to-server sync. A link has two ends: the server that issued a key (incoming) and the server that was given
/// the key (outgoing). The outgoing end does all the work: it pulls the other server's changes, then pushes its own,
/// so only it has to be able to reach the other one.
/// </summary>
public class PeerSyncService(
	NotesDbContext db,
	PeerFeed feed,
	PeerApplier applier,
	ServerSettingsService settings,
	PeerRequests requests,
	IHttpClientFactory http,
	IDataProtectionProvider protection,
	TimeProvider time,
	ILogger<PeerSyncService> logger)
{
	public const string HttpClientName = "peers";

	/// <summary>Changes are re-read this far back, so rows committed late by slow transactions are not missed.</summary>
	public static readonly TimeSpan Overlap = TimeSpan.FromMinutes(2);

	private static readonly ConcurrentDictionary<Guid, SemaphoreSlim> Locks = new();
	private static readonly PeerTable[] Tables = [PeerTable.Users, PeerTable.Vaults, PeerTable.Entries, PeerTable.Deletes];
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	private IDataProtector Protector => protection.CreateProtector("NotesVault.Peers.Key");
	private DateTime Now => time.GetUtcNow().UtcDateTime;

	// ---------- this server ----------

	/// <summary>The admin's "Server sync" switch. When off, nothing syncs and linked servers are turned away; links and keys stay.</summary>
	public async Task<bool> EnabledAsync(CancellationToken ct) => (await settings.GetAsync(ct)).PeerSyncEnabled;

	public static IResult TurnedOff() => Results.Problem(
		"Server sync is turned off on this server. An admin can turn it back on under Linked servers.",
		statusCode: StatusCodes.Status503ServiceUnavailable);


	public async Task<PeerHello> HelloAsync(CancellationToken ct)
	{
		var id = await settings.GetValueAsync("server.id", ct);
		if (!Guid.TryParse(id, out var serverId))
		{
			serverId = Guid.NewGuid();
			await settings.SetAsync("server.id", serverId.ToString(), ct);
			await db.SaveChangesAsync(ct);
		}

		var name = await settings.GetValueAsync("server.name", ct) ?? "Quanta";
		var version = typeof(PeerSyncService).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
		return new PeerHello(serverId, name, version);
	}

	/// <param name="viewer">The admin who looks: only their own files are named among the changes made here.</param>
	public async Task<PeerOverviewDto> OverviewAsync(CancellationToken ct, Guid viewer = default)
	{
		var hello = await HelloAsync(ct);
		var links = await db.PeerLinks.AsNoTracking().OrderBy(l => l.CreatedAt).ToListAsync(ct);
		var dtos = new List<PeerLinkDto>();
		foreach (var link in links)
		{
			var changes = link is { Flow: PeerFlow.Receive, MirroredAt: not null }
				? await applier.LocalChangesAsync(link.Id, viewer, ct)
				: null;
			dtos.Add(ToDto(link) with { LocalChanges = changes });
		}

		return new PeerOverviewDto(hello.ServerId, hello.Name, dtos);
	}

	public async Task<PeerOverviewDto> RenameServerAsync(string? name, CancellationToken ct)
	{
		await settings.SetAsync("server.name", CleanName(name, "Quanta"), ct);
		await db.SaveChangesAsync(ct);
		return await OverviewAsync(ct);
	}

	// ---------- managing links ----------

	/// <summary>Issues a key another server can use to link to this one. The key is returned once and only its hash is kept.</summary>
	public async Task<CreatedKeyDto> CreateKeyAsync(string? name, CancellationToken ct)
	{
		var key = "nvp_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', 'A').Replace('/', 'B').TrimEnd('=');
		var link = new PeerLink
		{
			Id = Guid.NewGuid(),
			Name = CleanName(name, "Linked server"),
			Direction = PeerDirection.Incoming,
			KeyHash = HashKey(key),
			CreatedAt = Now,
		};
		db.PeerLinks.Add(link);
		await db.SaveChangesAsync(ct);
		return new CreatedKeyDto(ToDto(link), key);
	}

	/// <summary>Links this server to another one with a key that server issued, after checking it answers.</summary>
	public async Task<PeerLinkDto> ConnectAsync(ConnectRequest request, CancellationToken ct)
	{
		var url = CleanUrl(request.Url);
		var key = request.Key?.Trim();
		if (string.IsNullOrEmpty(key))
		{
			throw new VaultException(VaultError.BadRequest, "Enter the key created on the other server.");
		}

		var interval = CleanInterval(request.IntervalMinutes ?? 15);
		var link = new PeerLink
		{
			Id = Guid.NewGuid(),
			Name = "",
			Direction = PeerDirection.Outgoing,
			Url = url,
			EncryptedKey = Protector.Protect(key),
			IntervalMinutes = interval,
			Flow = ParseFlow(request.Flow ?? "both"),
			CreatedAt = Now,
		};

		PeerHello remote;
		try
		{
			remote = await ExchangeHelloAsync(link, ct);
		}
		catch (PeerException e)
		{
			throw new VaultException(VaultError.BadRequest, e.Message);
		}

		if (await db.PeerLinks.AnyAsync(l => l.Direction == PeerDirection.Outgoing && l.RemoteServerId == remote.ServerId, ct))
		{
			throw new VaultException(VaultError.Conflict, $"This server is already linked to '{remote.Name}'.");
		}

		link.RemoteServerId = remote.ServerId;
		link.RemoteName = remote.Name;
		link.Name = CleanName(request.Name, remote.Name);
		db.PeerLinks.Add(link);
		await db.SaveChangesAsync(ct);
		return ToDto(link);
	}

	public async Task<PeerLinkDto> UpdateAsync(Guid id, UpdatePeerRequest request, CancellationToken ct)
	{
		var link = await FindAsync(id, ct);
		if (request.Name is not null)
		{
			link.Name = CleanName(request.Name, link.Name);
		}

		if (request.IntervalMinutes is { } interval)
		{
			link.IntervalMinutes = CleanInterval(interval);
			// The other server keeps the time: it takes this over when it asks for news.
			link.WantedInterval = link.Direction == PeerDirection.Incoming ? link.IntervalMinutes : null;
		}

		if (request.Flow is not null && ParseFlow(request.Flow) is var flow && flow != link.Flow)
		{
			// At once, also before the other server knows: a server that only sends takes nothing from now on.
			await SetFlowAsync(link, flow, ct);
			link.FlowPending = link.Direction == PeerDirection.Incoming;
		}

		await db.SaveChangesAsync(ct);
		return ToDto(link);
	}

	public async Task EnsureReceivesAsync(Guid id, CancellationToken ct)
	{
		if ((await FindAsync(id, ct)).Flow != PeerFlow.Receive)
		{
			throw new VaultException(VaultError.BadRequest, "Only a server that just receives can go back to what the other server has.");
		}
	}

	/// <summary>Changes the direction. What is known about the other server is worked out again.</summary>
	private async Task SetFlowAsync(PeerLink link, PeerFlow flow, CancellationToken ct)
	{
		link.Flow = flow;
		link.MirroredAt = null;
		// The end that runs a two-way sync goes on using what it knows about files.
		var all = link.Direction == PeerDirection.Incoming;
		await db.PeerEntryBases.Where(b => b.LinkId == link.Id
			&& (all || b.Hash == PeerApplier.VaultBase || b.Hash == PeerApplier.FolderBase)).ExecuteDeleteAsync(ct);
	}

	private static PeerFlow ParseFlow(string flow) => flow switch
	{
		"both" => PeerFlow.Both,
		"receive" => PeerFlow.Receive,
		"send" => PeerFlow.Send,
		_ => throw new VaultException(VaultError.BadRequest, "The direction must be both, receive or send."),
	};

	private static PeerFlow Opposite(PeerFlow flow) => flow switch
	{
		PeerFlow.Receive => PeerFlow.Send,
		PeerFlow.Send => PeerFlow.Receive,
		_ => PeerFlow.Both,
	};

	public async Task DeleteAsync(Guid id, CancellationToken ct)
	{
		db.PeerLinks.Remove(await FindAsync(id, ct));
		await db.SaveChangesAsync(ct);
	}

	// ---------- the incoming end: answering a linked server ----------

	/// <summary>The incoming link a request's bearer key belongs to, or null.</summary>
	public async Task<PeerLink?> AuthenticateAsync(HttpRequest request, CancellationToken ct)
	{
		var header = request.Headers.Authorization.ToString();
		if (!header.StartsWith("Bearer ", StringComparison.Ordinal))
		{
			return null;
		}

		var hash = HashKey(header["Bearer ".Length..].Trim());
		var link = await db.PeerLinks.FirstOrDefaultAsync(l => l.Direction == PeerDirection.Incoming && l.KeyHash == hash, ct);
		if (link is not null)
		{
			requests.Seen(link.Id);
		}

		return link;
	}

	public async Task<PeerHello> GreetAsync(PeerLink link, PeerHello caller, CancellationToken ct)
	{
		var hello = await HelloAsync(ct);
		if (caller.ServerId == hello.ServerId)
		{
			throw new VaultException(VaultError.BadRequest, "A server cannot be linked to itself.");
		}

		link.RemoteServerId = caller.ServerId;
		link.RemoteName = CleanName(caller.Name, "Linked server");
		link.LastSyncAt = Now;
		link.LastSyncOk = true;
		link.LastMessage = "Connected";
		await AgreeAsync(link, caller.Flow, ct);
		await db.SaveChangesAsync(ct);
		return hello with { Flow = Opposite(link.Flow), Mirrored = link.MirroredAt is not null };
	}

	/// <summary>Incoming: takes over the direction of the other server, unless another one was chosen here since.</summary>
	private async Task AgreeAsync(PeerLink link, PeerFlow? theirs, CancellationToken ct)
	{
		if (theirs is not { } flow)
		{
			return; // too old to know of directions
		}

		if (link.Flow == Opposite(flow))
		{
			link.FlowPending = false;
		}
		else if (!link.FlowPending)
		{
			await SetFlowAsync(link, Opposite(flow), ct);
		}
	}

	/// <param name="all">Everything, also what came from the other server, and files without their content.</param>
	public async Task<PeerPage> ChangesAsync(PeerLink link, PeerTable table, long since, bool all, CancellationToken ct)
	{
		EnsureMaySend(link);
		var page = await feed.ReadAsync(table, since, all ? null : link.Id, ct);
		return all ? page with { Items = page.Items.Select(PeerFeed.WithoutContent).ToList() } : page;
	}

	public Task<PeerPage> EntryAsync(PeerLink link, Guid id, CancellationToken ct)
	{
		EnsureMaySend(link);
		return feed.ReadEntryAsync(id, ct);
	}

	public async Task<PeerApplyResponse> FinishAsync(PeerLink link, PeerFinishRequest request, CancellationToken ct)
	{
		if (link.Flow != PeerFlow.Receive)
		{
			throw OtherDirection();
		}

		await applier.FinishMirrorAsync(link.Id, request.Revert, ct);
		return new PeerApplyResponse([]);
	}

	private static void EnsureMaySend(PeerLink link)
	{
		if (link.Flow == PeerFlow.Receive)
		{
			throw OtherDirection();
		}
	}

	private static VaultException OtherDirection() => new(VaultError.Conflict,
		"The direction of this link was changed on the other server. Sync again in a moment. If this message stays, update both servers.");

	public async Task<PeerApplyResponse> ReceiveAsync(PeerLink link, PeerApplyRequest request, CancellationToken ct)
	{
		var linkId = link.Id;
		var mirror = link.Flow == PeerFlow.Receive;
		if (link.Flow == PeerFlow.Send || (request.Full && !mirror))
		{
			throw OtherDirection(); // this server does not take changes from that one
		}

		var results = new List<PeerItemResult>();
		foreach (var item in request.Items)
		{
			if (mirror)
			{
				results.Add(await applier.MirrorAsync(item, linkId, request.Full, request.Force, ct));
				continue;
			}

			var @base = item.BaseHash is { } hash && item.BasePath is { } path ? new EntryBase(hash, path) : null;
			results.Add(await applier.ApplyAsync(item, linkId, @base, conflictCopies: false, ct));
		}

		await db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s
			.SetProperty(l => l.LastSyncAt, Now)
			.SetProperty(l => l.LastSyncOk, true)
			.SetProperty(l => l.LastMessage, $"Received {results.Count(r => r.Status == "applied")} changes"), ct);
		return new PeerApplyResponse(results);
	}

	public Task<bool> IsIncomingAsync(Guid id, CancellationToken ct) =>
		db.PeerLinks.AnyAsync(l => l.Id == id && l.Direction == PeerDirection.Incoming, ct);

	/// <summary>Answers the other server's question for news: another interval, or a sync that somebody asked for here.</summary>
	public async Task<PeerNews> TellNewsAsync(PeerLink link, PeerNewsRequest news, CancellationToken ct)
	{
		if (link.WantedInterval is null || link.WantedInterval == news.IntervalMinutes)
		{
			link.WantedInterval = null;
			link.IntervalMinutes = news.IntervalMinutes;
		}

		// What the other server received was sent from here.
		var done = news.Done is { } d
			? d with { Received = d.Sent, Sent = d.Received, Accounts = [], Message = d.Reverted ? d.Message : Describe(d.Sent, d.Received, d.Conflicts, d.Warnings.Count) }
			: null;
		if (done is not null)
		{
			link.LastMessage = done.Message;
		}

		await AgreeAsync(link, news.Flow, ct);
		await db.SaveChangesAsync(ct);
		var (sync, revert) = requests.Take(link.Id, news with { Done = done });
		return new PeerNews(link.WantedInterval, sync, Opposite(link.Flow), revert);
	}

	// ---------- the outgoing end: running a sync ----------

	/// <summary>Asks the other server for news, and does what it wants. True when that was a sync.</summary>
	public async Task<bool> AskNewsAsync(Guid id, CancellationToken ct)
	{
		var link = await FindAsync(id, ct);
		var interval = link.IntervalMinutes;
		if (await NewsAsync(link, new PeerNewsRequest(interval, Flow: link.Flow), ct) is not { } news)
		{
			return false;
		}

		var changed = false;
		if (news.IntervalMinutes is { } wanted && wanted != interval && wanted is >= 0 and <= 10080)
		{
			interval = wanted;
			link.IntervalMinutes = wanted;
			changed = true;
		}

		if (news.Flow is { } flow && flow != link.Flow)
		{
			await SetFlowAsync(link, flow, ct);
			changed = true;
		}

		if (changed)
		{
			await db.SaveChangesAsync(ct);
			if (!news.SyncNow)
			{
				await NewsAsync(link, new PeerNewsRequest(interval, Flow: link.Flow), ct); // so that it knows at once
			}
		}

		if (!news.SyncNow)
		{
			return false;
		}

		PeerNewsRequest outcome;
		try
		{
			outcome = new PeerNewsRequest(interval, await SyncAsync(id, ct, revert: news.Revert), Flow: link.Flow);
		}
		catch (VaultException e)
		{
			outcome = new PeerNewsRequest(interval, Error: e.Message, Flow: link.Flow);
		}

		await NewsAsync(link, outcome, ct);
		return true;
	}

	/// <summary>Null when the other server is away, turned off or too old to have news. The next sync tells the admin about that.</summary>
	private async Task<PeerNews?> NewsAsync(PeerLink link, PeerNewsRequest body, CancellationToken ct)
	{
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
		timeout.CancelAfter(TimeSpan.FromSeconds(15));
		try
		{
			using var client = CreateClient(link);
			return await PostAsync<PeerNews>(client, "api/peer/news", body, timeout.Token);
		}
		catch (Exception e) when (e is PeerException or HttpRequestException or OperationCanceledException or JsonException
			or CryptographicException && !ct.IsCancellationRequested)
		{
			logger.LogDebug(e, "No news from server {Name}", link.Name);
			return null;
		}
	}


	/// <param name="revert">One-way sync: also undo what was changed on the server that only receives.</param>
	/// <param name="progress">Told how many changes were received and sent so far.</param>
	public async Task<PeerSyncResult> SyncAsync(Guid id, CancellationToken ct, Action<int, int>? progress = null, bool revert = false)
	{
		var gate = Locks.GetOrAdd(id, _ => new SemaphoreSlim(1, 1));
		if (!await gate.WaitAsync(TimeSpan.FromMinutes(5), ct))
		{
			throw new VaultException(VaultError.Conflict, "A sync with this server is already running.");
		}

		try
		{
			if (!await EnabledAsync(ct))
			{
				throw new VaultException(VaultError.BadRequest, "Server sync is turned off. Turn it on to sync.");
			}

			var link = await FindAsync(id, ct);
			if (link.Direction != PeerDirection.Outgoing)
			{
				throw new VaultException(VaultError.BadRequest, "The other server runs the sync for this link.");
			}

			PeerSyncResult result;
			try
			{
				result = await RunAsync(link, progress, revert, ct);
			}
			catch (Exception e) when (e is PeerException or HttpRequestException or TaskCanceledException or JsonException
				&& !ct.IsCancellationRequested)
			{
				logger.LogWarning(e, "Sync with server {Name} failed", link.Name);
				await RecordAsync(id, false, e is PeerException ? e.Message : $"Could not reach the server: {e.Message}", ct);
				throw new VaultException(VaultError.BadRequest, e is PeerException ? e.Message : $"Could not reach the server: {e.Message}");
			}

			await RecordAsync(id, true, result.Message, ct);
			return result;
		}
		finally
		{
			gate.Release();
		}
	}

	private async Task<PeerSyncResult> RunAsync(PeerLink link, Action<int, int>? progress, bool revert, CancellationToken ct)
	{
		var remote = await ExchangeHelloAsync(link, ct);
		if (link.RemoteServerId is { } known && known != remote.ServerId)
		{
			throw new PeerException("A different server now answers at this address. Remove the link and connect again.");
		}

		if (remote.Flow is { } wanted && wanted != link.Flow)
		{
			await SetFlowAsync(link, wanted, ct);
			await db.SaveChangesAsync(ct);
			remote = await ExchangeHelloAsync(link, ct); // so that it knows
		}

		if (remote.Flow is null && link.Flow != PeerFlow.Both)
		{
			throw new PeerException("The other server does not know one-way sync yet. Update it to the latest version of Quanta.");
		}

		if (revert && link.Flow == PeerFlow.Both)
		{
			throw new PeerException("The servers sync both ways now, so there is nothing to revert.");
		}

		var receives = link.Flow == PeerFlow.Receive;
		var compare = revert || (receives ? link.MirroredAt is null : link.Flow == PeerFlow.Send && !remote.Mirrored);
		var linkId = link.Id;
		var cursors = string.IsNullOrEmpty(link.Cursors)
			? new PeerCursors()
			: JsonSerializer.Deserialize<PeerCursors>(link.Cursors, Json) ?? new PeerCursors();
		int received = 0, sent = 0, conflicts = 0;
		var warnings = new List<string>();
		var accounts = new List<string>();
		using var client = CreateClient(link);

		// 1. Pull: apply the other server's changes, making conflict copies where both sides changed a file.
		foreach (var table in link.Flow == PeerFlow.Send ? [] : Tables)
		{
			var since = Back(cursors.Pull.GetValueOrDefault(table));
			while (true)
			{
				var page = await GetAsync<PeerPage>(client, $"api/peer/changes?table={table}&since={since}", ct);
				foreach (var item in page.Items)
				{
					if (!receives && await applier.IsOutdatedVaultAsync(item, cursors, ct))
					{
						continue;
					}

					var @base = await BaseAsync(linkId, item.Id, ct);
					var result = receives
						? await applier.MirrorAsync(item, linkId, full: false, force: false, ct)
						: await applier.ApplyAsync(item, linkId, @base, conflictCopies: true, ct);
					if (result.Status == "skipped")
					{
						Warn(warnings, item, result);
						continue;
					}

					if (result.Message == PeerApplier.ConflictCopy)
					{
						conflicts++;
					}

					if (result.Message == PeerApplier.PasswordTaken)
					{
						accounts.Add(item.Email!);
					}

					if (!receives)
					{
						await SetBaseAsync(linkId, item, PeerApplier.HashOf(item), item.Path, ct);
					}

					if (result.Status == "applied")
					{
						received++;
						progress?.Invoke(received, sent);
					}
				}

				cursors.Pull[table] = Math.Max(cursors.Pull.GetValueOrDefault(table), page.Next);
				await SaveCursorsAsync(linkId, cursors, ct);
				if (!page.More)
				{
					break;
				}

				since = page.Next;
			}
		}

		// 2. Push: send this server's changes (including ones from other linked servers), each with the last agreed state.
		foreach (var table in receives ? [] : Tables)
		{
			var since = Back(cursors.Push.GetValueOrDefault(table));
			while (true)
			{
				var page = await feed.ReadAsync(table, since, linkId, ct);
				if (page.Items.Count > 0)
				{
					var items = new List<PeerItem>();
					foreach (var item in page.Items)
					{
						var @base = await BaseAsync(linkId, item.Id, ct);
						items.Add(@base is null ? item : item with { BaseHash = @base.Hash, BasePath = @base.Path });
					}

					foreach (var result in await SendAsync(client, items, ct))
					{
						var item = items.FirstOrDefault(i => i.Id == result.Id);
						if (item is null)
						{
							continue;
						}

						switch (result.Status)
						{
							case "applied" or PeerApplier.Unchanged:
								if (item.Type == "delete")
								{
									await db.PeerEntryBases.Where(b => b.LinkId == linkId && b.EntryId == item.Id).ExecuteDeleteAsync(ct);
								}
								else
								{
									await SetBaseAsync(linkId, item, result.Hash ?? PeerApplier.HashOf(item), result.Path ?? item.Path, ct);
								}

								if (result.Status == "applied")
								{
									sent++;
								}

								if (result.Message == PeerApplier.ConflictCopy)
								{
									conflicts++;
								}

								break;
							case "conflict":
								conflicts++; // resolved on the next pull, which brings the other server's version
								break;
							case "kept" or PeerApplier.Held:
								break;
							default:
								Warn(warnings, item, result);
								break;
						}
					}

				}

				progress?.Invoke(received, sent);
				cursors.Push[table] = Math.Max(cursors.Push.GetValueOrDefault(table), page.Next);
				await SaveCursorsAsync(linkId, cursors, ct);
				if (!page.More)
				{
					break;
				}

				since = page.Next;
			}
		}

		// 3. One way: the receiving server compares everything once, or goes back to what the other one has.
		if (compare)
		{
			foreach (var table in Tables.Where(t => t != PeerTable.Deletes))
			{
				long since = 0;
				while (true)
				{
					var page = receives
						? await GetAsync<PeerPage>(client, $"api/peer/changes?table={table}&since={since}&all=true", ct)
						: await feed.ReadAsync(table, since, null, ct);
					if (receives)
					{
						foreach (var item in page.Items)
						{
							var result = await applier.MirrorAsync(item, linkId, full: true, revert, ct);
							if (result.Status == PeerApplier.Need)
							{
								var entry = await GetAsync<PeerPage>(client, $"api/peer/entry?id={item.Id}", ct);
								if (entry.Items.Count == 0)
								{
									continue; // deleted there just now
								}

								result = await applier.MirrorAsync(entry.Items[0], linkId, full: true, revert, ct);
							}

							Count(item, result, ref received);
						}
					}
					else if (page.Items.Count > 0)
					{
						var results = await SendAsync(client, page.Items.Select(PeerFeed.WithoutContent).ToList(), ct, true, revert);
						var needed = results.Where(r => r.Status == PeerApplier.Need).Select(r => r.Id).ToHashSet();
						if (needed.Count > 0)
						{
							results.AddRange(await SendAsync(client, page.Items.Where(i => needed.Contains(i.Id)).ToList(), ct, true, revert));
						}

						foreach (var result in results.Where(r => r.Status != PeerApplier.Need))
						{
							if (page.Items.FirstOrDefault(i => i.Id == result.Id) is { } item)
							{
								Count(item, result, ref sent);
								if (result.Status is "applied" or PeerApplier.Unchanged)
								{
									await SetBaseAsync(linkId, item, PeerApplier.HashOf(item), item.Path, ct);
								}
							}
						}
					}

					progress?.Invoke(received, sent);
					if (!page.More)
					{
						break;
					}

					since = page.Next;
				}
			}
		}

		if (receives)
		{
			await applier.FinishMirrorAsync(linkId, revert, ct);
		}
		else if (link.Flow == PeerFlow.Send)
		{
			await PostAsync<PeerApplyResponse>(client, "api/peer/finish", new PeerFinishRequest(revert), ct);
		}

		var message = revert && warnings.Count == 0 ? "The same as the other server again" : Describe(received, sent, conflicts, warnings.Count);
		return new PeerSyncResult(received, sent, conflicts, warnings.Take(20).ToList(), message, accounts, revert);

		void Count(PeerItem item, PeerItemResult result, ref int counter)
		{
			if (result.Status == "skipped")
			{
				Warn(warnings, item, result);
			}
			else if (result.Status == "applied")
			{
				counter++;
			}
		}
	}

	// ---------- helpers ----------

	private static string Describe(int received, int sent, int conflicts, int skipped)
	{
		var message = received == 0 && sent == 0 && conflicts == 0
			? "Already up to date"
			: string.Join(", ", new[]
			{
				received > 0 ? $"{received} received" : null,
				sent > 0 ? $"{sent} sent" : null,
				conflicts > 0 ? $"{conflicts} conflict{(conflicts == 1 ? "" : "s")}" : null,
			}.Where(s => s is not null));
		return skipped > 0 ? $"{message} ({skipped} skipped)" : message;
	}

	private async Task<PeerHello> ExchangeHelloAsync(PeerLink link, CancellationToken ct)
	{
		using var client = CreateClient(link);
		var hello = await PostAsync<PeerHello>(client, "api/peer/hello", await HelloAsync(ct) with { Flow = link.Flow }, ct);
		if (hello.ServerId == (await HelloAsync(ct)).ServerId)
		{
			throw new PeerException("That address is this server. Use the address of the other server.");
		}

		return hello;
	}

	private HttpClient CreateClient(PeerLink link)
	{
		var client = http.CreateClient(HttpClientName);
		client.BaseAddress = new Uri(link.Url!.TrimEnd('/') + "/");
		client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", Protector.Unprotect(link.EncryptedKey!));
		return client;
	}

	/// <summary>
	/// Sends changes in one request, or in smaller ones when something in front of the other server refuses it for its
	/// size: many web proxies allow only a few megabytes, and that must not stop all the rest from being synced.
	/// </summary>
	private static async Task<List<PeerItemResult>> SendAsync(HttpClient client, List<PeerItem> items, CancellationToken ct,
		bool full = false, bool force = false)
	{
		using (var response = await client.PostAsJsonAsync("api/peer/apply", new PeerApplyRequest(items, full, force), Json, ct))
		{
			if (response.StatusCode != HttpStatusCode.RequestEntityTooLarge)
			{
				return (await ReadAsync<PeerApplyResponse>(response, ct)).Results;
			}
		}

		if (items.Count == 1)
		{
			return
			[
				new PeerItemResult(items[0].Id, "skipped", Message: "too large for the web proxy in front of the other server. "
					+ "Allow larger requests there (client_max_body_size in nginx), then remove this link and link again."),
			];
		}

		var half = items.Count / 2;
		var results = await SendAsync(client, items[..half], ct, full, force);
		results.AddRange(await SendAsync(client, items[half..], ct, full, force));
		return results;
	}

	private static async Task<T> GetAsync<T>(HttpClient client, string path, CancellationToken ct)
	{
		using var response = await client.GetAsync(path, ct);
		return await ReadAsync<T>(response, ct);
	}

	private static async Task<T> PostAsync<T>(HttpClient client, string path, object body, CancellationToken ct)
	{
		using var response = await client.PostAsJsonAsync(path, body, Json, ct);
		return await ReadAsync<T>(response, ct);
	}

	private static async Task<T> ReadAsync<T>(HttpResponseMessage response, CancellationToken ct)
	{
		if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
		{
			throw new PeerException("The other server did not accept the key. Create a new key there and connect again.");
		}

		if (response.StatusCode == HttpStatusCode.NotFound)
		{
			throw new PeerException("No Quanta server with server sync answered at that address.");
		}

		if (!response.IsSuccessStatusCode)
		{
			var detail = await response.Content.ReadAsStringAsync(ct);
			var message = TryDetail(detail) ?? $"The other server answered {(int)response.StatusCode} {response.ReasonPhrase}.";
			throw new PeerException(message);
		}

		try
		{
			return await response.Content.ReadFromJsonAsync<T>(Json, ct)
				?? throw new PeerException("The other server sent an empty answer.");
		}
		catch (JsonException)
		{
			throw new PeerException("The other server's answer was not understood. Is that the address of a Quanta server?");
		}
	}

	private static string? TryDetail(string body)
	{
		try
		{
			using var doc = JsonDocument.Parse(body);
			return doc.RootElement.TryGetProperty("detail", out var d) ? d.GetString() : null;
		}
		catch (JsonException)
		{
			return null;
		}
	}

	private async Task<EntryBase?> BaseAsync(Guid linkId, Guid entryId, CancellationToken ct) =>
		await db.PeerEntryBases.AsNoTracking()
			.Where(b => b.LinkId == linkId && b.EntryId == entryId)
			.Select(b => new EntryBase(b.Hash, b.Path))
			.FirstOrDefaultAsync(ct);

	private async Task SetBaseAsync(Guid linkId, PeerItem item, string hash, string? path, CancellationToken ct)
	{
		if (item.Type == "delete")
		{
			await db.PeerEntryBases.Where(b => b.LinkId == linkId && b.EntryId == item.Id).ExecuteDeleteAsync(ct);
			return;
		}

		if (item.Type != "entry" || item.IsFolder || path is null)
		{
			return;
		}

		db.ChangeTracker.Clear();
		var row = await db.PeerEntryBases.FirstOrDefaultAsync(b => b.LinkId == linkId && b.EntryId == item.Id, ct);
		if (row is null)
		{
			db.PeerEntryBases.Add(new PeerEntryBase { LinkId = linkId, EntryId = item.Id, Hash = hash, Path = path });
		}
		else
		{
			row.Hash = hash;
			row.Path = path;
		}

		await db.SaveChangesAsync(ct);
		db.ChangeTracker.Clear();
	}

	private Task SaveCursorsAsync(Guid linkId, PeerCursors cursors, CancellationToken ct)
	{
		var json = JsonSerializer.Serialize(cursors, Json);
		return db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s.SetProperty(l => l.Cursors, json), ct);
	}

	private Task RecordAsync(Guid linkId, bool ok, string message, CancellationToken ct)
	{
		var now = Now;
		var text = message.Length > 2000 ? message[..2000] : message;
		return db.PeerLinks.Where(l => l.Id == linkId).ExecuteUpdateAsync(s => s
			.SetProperty(l => l.LastSyncAt, now)
			.SetProperty(l => l.LastSyncOk, ok)
			.SetProperty(l => l.LastMessage, text), CancellationToken.None);
	}

	private static void Warn(List<string> warnings, PeerItem item, PeerItemResult result) =>
		warnings.Add($"{item.Path ?? item.Name ?? item.Email ?? item.Type}: {result.Message}");

	private static long Back(long ticks) => Math.Max(0, ticks - Overlap.Ticks);

	private async Task<PeerLink> FindAsync(Guid id, CancellationToken ct) =>
		await db.PeerLinks.FirstOrDefaultAsync(l => l.Id == id, ct)
		?? throw new VaultException(VaultError.NotFound, "Linked server not found.");

	public static string HashKey(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key)));

	private static string CleanName(string? name, string fallback)
	{
		var clean = name?.Trim();
		if (string.IsNullOrEmpty(clean))
		{
			return fallback;
		}

		return clean.Length > 100 ? clean[..100] : clean;
	}

	private static int CleanInterval(int minutes) => minutes is >= 0 and <= 10080
		? minutes
		: throw new VaultException(VaultError.BadRequest, "The interval must be between 0 and 10080 minutes.");

	private static string CleanUrl(string? raw)
	{
		var text = raw?.Trim() ?? "";
		if (!text.Contains("://", StringComparison.Ordinal))
		{
			text = "https://" + text;
		}

		if (!Uri.TryCreate(text, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
			|| string.IsNullOrEmpty(uri.Host) || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.UserInfo))
		{
			throw new VaultException(VaultError.BadRequest, "Enter the other server's address, like https://notes.example.com.");
		}

		return uri.GetLeftPart(UriPartial.Path).TrimEnd('/');
	}

	private static long Ms(DateTime value) =>
		new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

	private PeerLinkDto ToDto(PeerLink l) => new(
		l.Id,
		l.Name,
		l.Direction == PeerDirection.Outgoing ? "outgoing" : "incoming",
		l.Url,
		l.RemoteName,
		l.IntervalMinutes,
		Ms(l.CreatedAt),
		l.LastSyncAt is { } at ? Ms(at) : null,
		l.LastSyncOk,
		l.LastMessage,
		l.Direction == PeerDirection.Outgoing || requests.Listens(l.Id),
		l.Flow.ToString().ToLowerInvariant(),
		l.FlowPending);
}
