using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>One sync with another server, from the first to the last change. Each step can run twice without harm.</summary>
public class PeerSyncRun(NotesDbContext db, PeerFeed feed, PeerApplier applier, PeerBases bases, PeerClient client, PeerLink link,
	Action<int, int>? progress, bool revert, CancellationToken ct)
{
	/// <summary>Changes are re-read this far back, so rows committed late by slow transactions are not missed.</summary>
	public static readonly TimeSpan Overlap = TimeSpan.FromMinutes(2);

	private static readonly PeerTable[] Tables = [PeerTable.Users, PeerTable.Vaults, PeerTable.Entries, PeerTable.Deletes];
	private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

	private readonly Guid _linkId = link.Id;
	private readonly PeerFlow _flow = link.Flow;
	private readonly bool _mirrored = link.MirroredAt is not null;
	private readonly PeerCursors _cursors = string.IsNullOrEmpty(link.Cursors)
		? new PeerCursors()
		: JsonSerializer.Deserialize<PeerCursors>(link.Cursors, Json) ?? new PeerCursors();
	private readonly List<string> _warnings = [];
	private readonly List<string> _accounts = [];
	private int _received;
	private int _sent;
	private int _conflicts;

	private bool Receives => _flow == PeerFlow.Receive;

	/// <param name="remoteMirrored">The other server only receives, and has compared everything already.</param>
	public async Task<PeerSyncResult> RunAsync(bool remoteMirrored)
	{
		if (_flow != PeerFlow.Send)
		{
			await PullAsync();
		}

		if (!Receives)
		{
			await PushAsync();
		}

		if (revert || (Receives && !_mirrored) || (_flow == PeerFlow.Send && !remoteMirrored))
		{
			await CompareAsync();
		}

		if (Receives)
		{
			await applier.FinishMirrorAsync(_linkId, revert, ct);
		}
		else if (_flow == PeerFlow.Send)
		{
			await client.FinishAsync(revert, ct);
		}

		var message = revert && _warnings.Count == 0
			? "The same as the other server again"
			: PeerSyncResult.Describe(_received, _sent, _conflicts, _warnings.Count);
		return new PeerSyncResult(_received, _sent, _conflicts, _warnings.Take(20).ToList(), message, _accounts, revert);
	}

	// ---------- pull: the other server's changes, with conflict copies where both sides changed a file ----------

	private async Task PullAsync()
	{
		foreach (var table in Tables)
		{
			await EachPageAsync(Back(_cursors.Pull, table), since => client.ChangesAsync(table, since, all: false, ct), async page =>
			{
				foreach (var item in page.Items)
				{
					await TakeAsync(item);
				}

				await SaveCursorAsync(_cursors.Pull, table, page.Next);
			});
		}
	}

	private async Task TakeAsync(PeerItem item)
	{
		if (!Receives && await applier.IsOutdatedVaultAsync(item, _cursors, ct))
		{
			return;
		}

		var result = Receives
			? await applier.MirrorAsync(item, _linkId, full: false, force: false, ct)
			: await applier.ApplyAsync(item, _linkId, await bases.FindAsync(_linkId, item.Id, ct), conflictCopies: true, ct);
		if (result.Status == "skipped")
		{
			Warn(item, result);
			return;
		}

		if (result.Message == PeerApplier.ConflictCopy)
		{
			_conflicts++;
		}

		if (result.Message == PeerApplier.PasswordTaken)
		{
			_accounts.Add(item.Email!);
		}

		if (!Receives)
		{
			await bases.SetAsync(_linkId, item, PeerApplier.HashOf(item), item.Path, ct);
		}

		if (result.Status == "applied")
		{
			_received++;
			ReportProgress();
		}
	}

	// ---------- push: this server's changes, also those from other linked servers, each with the last agreed state ----------

	private async Task PushAsync()
	{
		foreach (var table in Tables)
		{
			await EachPageAsync(Back(_cursors.Push, table), since => feed.ReadAsync(table, since, _linkId, ct), async page =>
			{
				if (page.Items.Count > 0)
				{
					await GiveAsync(page.Items);
				}

				ReportProgress();
				await SaveCursorAsync(_cursors.Push, table, page.Next);
			});
		}
	}

	private async Task GiveAsync(List<PeerItem> changed)
	{
		var items = new List<PeerItem>();
		foreach (var item in changed)
		{
			var agreed = await bases.FindAsync(_linkId, item.Id, ct);
			items.Add(agreed is null ? item : item with { BaseHash = agreed.Hash, BasePath = agreed.Path });
		}

		foreach (var result in await client.SendAsync(items, ct))
		{
			if (items.FirstOrDefault(i => i.Id == result.Id) is { } item)
			{
				await NoteAnswerAsync(item, result);
			}
		}
	}

	private async Task NoteAnswerAsync(PeerItem item, PeerItemResult result)
	{
		switch (result.Status)
		{
			case "applied" or PeerApplier.Unchanged:
				await bases.SetAsync(_linkId, item, result.Hash ?? PeerApplier.HashOf(item), result.Path ?? item.Path, ct);
				if (result.Status == "applied")
				{
					_sent++;
				}

				if (result.Message == PeerApplier.ConflictCopy)
				{
					_conflicts++;
				}

				break;
			case "conflict":
				_conflicts++; // resolved on the next pull, which brings the other server's version
				break;
			case "kept" or PeerApplier.Held:
				break;
			default:
				Warn(item, result);
				break;
		}
	}

	// ---------- compare, one way only: everything, once or to go back to what the sending server has ----------

	private async Task CompareAsync()
	{
		foreach (var table in Tables.Where(t => t != PeerTable.Deletes))
		{
			await EachPageAsync(0, since => Receives ? client.ChangesAsync(table, since, all: true, ct) : feed.ReadAsync(table, since, null, ct),
				async page =>
				{
					if (Receives)
					{
						await CompareHereAsync(page.Items);
					}
					else if (page.Items.Count > 0)
					{
						await CompareThereAsync(page.Items);
					}

					ReportProgress();
				});
		}
	}

	private async Task CompareHereAsync(List<PeerItem> items)
	{
		foreach (var item in items)
		{
			var result = await applier.MirrorAsync(item, _linkId, full: true, revert, ct);
			if (result.Status == PeerApplier.Need)
			{
				if (await client.EntryAsync(item.Id, ct) is not { } entry)
				{
					continue; // deleted there just now
				}

				result = await applier.MirrorAsync(entry, _linkId, full: true, revert, ct);
			}

			Count(item, result, ref _received);
		}
	}

	private async Task CompareThereAsync(List<PeerItem> items)
	{
		var results = await client.SendAsync(items.Select(PeerFeed.WithoutContent).ToList(), ct, full: true, revert);
		var needed = results.Where(r => r.Status == PeerApplier.Need).Select(r => r.Id).ToHashSet();
		if (needed.Count > 0)
		{
			results.AddRange(await client.SendAsync(items.Where(i => needed.Contains(i.Id)).ToList(), ct, full: true, revert));
		}

		foreach (var result in results.Where(r => r.Status != PeerApplier.Need))
		{
			if (items.FirstOrDefault(i => i.Id == result.Id) is not { } item)
			{
				continue;
			}

			Count(item, result, ref _sent);
			if (result.Status is "applied" or PeerApplier.Unchanged)
			{
				await bases.SetAsync(_linkId, item, PeerApplier.HashOf(item), item.Path, ct);
			}
		}
	}

	// ---------- helpers ----------

	private static async Task EachPageAsync(long since, Func<long, Task<PeerPage>> read, Func<PeerPage, Task> handle)
	{
		while (true)
		{
			var page = await read(since);
			await handle(page);
			if (!page.More)
			{
				return;
			}

			since = page.Next;
		}
	}

	private static long Back(Dictionary<PeerTable, long> cursors, PeerTable table) =>
		Math.Max(0, cursors.GetValueOrDefault(table) - Overlap.Ticks);

	private Task SaveCursorAsync(Dictionary<PeerTable, long> cursors, PeerTable table, long next)
	{
		cursors[table] = Math.Max(cursors.GetValueOrDefault(table), next);
		var json = JsonSerializer.Serialize(_cursors, Json);
		return db.PeerLinks.Where(l => l.Id == _linkId).ExecuteUpdateAsync(s => s.SetProperty(l => l.Cursors, json), ct);
	}

	private void Count(PeerItem item, PeerItemResult result, ref int counter)
	{
		if (result.Status == "skipped")
		{
			Warn(item, result);
		}
		else if (result.Status == "applied")
		{
			counter++;
		}
	}

	private void Warn(PeerItem item, PeerItemResult result) =>
		_warnings.Add($"{item.Path ?? item.Name ?? item.Email ?? item.Type}: {result.Message}");

	private void ReportProgress() => progress?.Invoke(_received, _sent);
}
