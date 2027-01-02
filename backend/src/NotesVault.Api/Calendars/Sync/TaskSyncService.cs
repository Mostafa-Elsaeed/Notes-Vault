using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Mcp;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Sync;

/// <param name="NeedsSignIn">The Google account has to allow Tasks. Until then nothing was changed.</param>
public record TaskSyncResult(int Added, int Changed, int Removed, int Unchanged, bool NeedsSignIn, string? Problem = null);

public record SyncTasksRequest(Guid VaultId);

/// <param name="PathKey">The note it is, by its <c>VaultPath.Key</c>, so the client can match it to a task.</param>
/// <param name="Provider">Where it came from: "google" or "microsoft".</param>
public record ImportedTask(string PathKey, string Provider);

/// <summary>
/// Keeps a vault's dated tasks (without a time) and a connected Google account in step, both ways.
/// Who made a task owns it: a task made in Quanta is pushed to Google and changed or deleted only from Quanta;
/// a task made in Google (in the vault's own list or the account's default list) is shown in Quanta but changed or
/// deleted only from Google — a change or delete in Quanta is put back on the next sync. Quanta's own tasks go into
/// the vault's own list ("Quanta — &lt;vault&gt;"), so vaults do not mix; a Google task in a shared list is taken into one vault only.
/// </summary>
public class TaskSyncService(NotesDbContext db, TaskReader tasks, TaskNotes notes, CalendarAccounts accounts, GoogleTasks google, TimeProvider time)
{
	private const string Kind = "task";
	private const string FromQuanta = "quanta";
	private const string FromGoogle = "google";

	public async Task<TaskSyncResult> SyncToGoogleAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		var vault = await db.Vaults.AsNoTracking().FirstOrDefaultAsync(v => v.Id == vaultId && v.OwnerId == userId, ct)
			?? throw new VaultException(VaultError.NotFound, "This vault does not exist.");

		var account = await db.CalendarAccounts.AsNoTracking()
			.Where(a => a.UserId == userId && a.Provider == GoogleCalendars.Provider)
			.OrderBy(a => a.CreatedAt).FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.BadRequest, "Connect a Google account first.");
		if (account.NeedsSignIn)
		{
			return new TaskSyncResult(0, 0, 0, 0, NeedsSignIn: true, "Sign in to Google again.");
		}

		string token;
		try
		{
			(_, token) = await accounts.OpenAsync(account.Id, ct);
		}
		catch (CalendarProviderException e)
		{
			return new TaskSyncResult(0, 0, 0, 0, e.NeedsSignIn, e.Message);
		}

		var result = new Counts();
		try
		{
			await ReconcileAsync(token, userId, account.Id, vault, result, ct);
		}
		catch (CalendarProviderException e)
		{
			// Keep what did go through, and tell the person what to do.
			await db.SaveChangesAsync(ct);
			return new TaskSyncResult(result.Added, result.Changed, result.Removed, result.Unchanged, e.NeedsSignIn, e.Message);
		}

		await db.SaveChangesAsync(ct);
		return new TaskSyncResult(result.Added, result.Changed, result.Removed, result.Unchanged, NeedsSignIn: false);
	}

	/// <summary>The tasks in a vault that were made in a connected account and are only shown here, by path, so the client can mark them as not its own to change.</summary>
	public async Task<IReadOnlyList<ImportedTask>> ImportedAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		var owns = await db.Vaults.AsNoTracking().AnyAsync(v => v.Id == vaultId && v.OwnerId == userId, ct);
		if (!owns)
		{
			throw new VaultException(VaultError.NotFound, "This vault does not exist.");
		}

		return await db.CalendarTaskLinks.AsNoTracking()
			.Where(l => l.UserId == userId && l.VaultId == vaultId && l.Kind == Kind && l.Origin == FromGoogle)
			.Join(db.CalendarAccounts.AsNoTracking(), l => l.AccountId, a => a.Id, (l, a) => new ImportedTask(l.PathKey, a.Provider))
			.ToListAsync(ct);
	}

	private async Task ReconcileAsync(string token, Guid userId, Guid accountId, Vault vault, Counts result, CancellationToken ct)
	{
		var ownListId = await google.EnsureListAsync(token, ListTitle(vault.Name), ct);
		var folder = await tasks.TaskFolderAsync(vault.Id, ct);

		// The dated, timeless tasks of the vault now, by note, with the title taken from the file name and the list it is in.
		var found = await tasks.TasksAsync(vault.Id, ct);
		var listByPath = found.ToDictionary(t => t.PathKey, t => t.List.Length > 0 ? t.List : "Inbox");
		var wanted = found
			.Select(t => (t.PathKey, Name: NoteName(t.Path), Task: TaskNote.Parse(t.Content)))
			.Where(t => t.Task is { Day: not null, Time: null } && t.Name.Length > 0)
			.ToDictionary(t => t.PathKey, t => new GoogleTask(t.Name, t.Task.Day!.Value, t.Task.Done));

		var links = await db.CalendarTaskLinks
			.Where(l => l.AccountId == accountId && l.VaultId == vault.Id && l.Kind == Kind).ToListAsync(ct);

		// Tasks Quanta made that still sit in an old shared list: take them out there, then remake them in this vault's own list.
		// Tasks made in Google keep the list they are in (the account's default, say), so they are left where they are.
		foreach (var old in links.Where(l => l.Origin != FromGoogle && l.RemoteId.Length > 0 && l.RemoteParent != ownListId))
		{
			await TryDeleteRemoteAsync(token, old.RemoteParent, old.RemoteId, ct);
			old.RemoteId = "";
			old.RemoteParent = ownListId;
		}

		// Read the vault's own list (where Quanta's tasks round-trip) and the account's default list (where people add tasks by hand).
		var remote = new Dictionary<(string List, string Id), GoogleTaskRow>();
		foreach (var list in new[] { ownListId, GoogleTasks.DefaultList }.Distinct())
		{
			foreach (var row in await google.ListAllAsync(token, list, ct))
			{
				if (row.Due is not null && row.Title.Length > 0)
				{
					remote[(list, row.Id)] = row;
				}
			}
		}

		var mine = links.Where(l => l.RemoteId.Length > 0).Select(l => (l.RemoteParent, l.RemoteId)).ToHashSet();
		// A task in a shared list (the default) is taken into one vault only, so it is not brought in twice.
		var claimedElsewhere = (await db.CalendarTaskLinks
			.Where(l => l.UserId == userId && l.Kind == Kind && l.VaultId != vault.Id && l.RemoteId.Length > 0)
			.Select(l => new { l.RemoteParent, l.RemoteId }).ToListAsync(ct))
			.Select(l => (l.RemoteParent, l.RemoteId)).ToHashSet();

		var byPath = links.ToDictionary(l => l.PathKey);

		// Every tracked task: reconcile the two sides, by who owns it.
		foreach (var link in links)
		{
			var note = wanted.TryGetValue(link.PathKey, out var w) ? (GoogleTask?)w : null;
			var row = link.RemoteId.Length > 0 && remote.TryGetValue((link.RemoteParent, link.RemoteId), out var g) ? g : null;
			var list = listByPath.GetValueOrDefault(link.PathKey, "Inbox");
			await ReconcileLinkAsync(token, userId, vault.Id, ownListId, folder, list, link, note, row, result, ct);
		}

		// New in Quanta: a dated note that Google does not know yet → put it in this vault's own list.
		foreach (var (pathKey, task) in wanted.Where(t => !byPath.ContainsKey(t.Key)))
		{
			var id = await google.CreateAsync(token, ownListId, task, ct);
			db.CalendarTaskLinks.Add(Link(userId, vault.Id, accountId, pathKey, ownListId, id, Hash(task), FromQuanta));
			result.Added++;
		}

		// New in Google: a dated task made there (in either list) becomes a note in the vault, unless another vault already took it.
		var intoList = listByPath.Values.FirstOrDefault() ?? "Inbox";
		foreach (var ((listId, id), row) in remote)
		{
			if (mine.Contains((listId, id)) || claimedElsewhere.Contains((listId, id)))
			{
				continue;
			}

			var pathKey = await notes.CreateAsync(userId, vault.Id, folder, intoList, row, ct);
			db.CalendarTaskLinks.Add(Link(userId, vault.Id, accountId, pathKey, listId, id, Hash(row), FromGoogle));
			result.Added++;
		}
	}

	private async Task ReconcileLinkAsync(string token, Guid userId, Guid vaultId, string ownListId, string folder, string list,
		CalendarTaskLink link, GoogleTask? note, GoogleTaskRow? remote, Counts result, CancellationToken ct)
	{
		var fromGoogle = link.Origin == FromGoogle;

		// Gone in Quanta.
		if (note is null)
		{
			if (remote is null)
			{
				// Gone on both sides (or the remote was already cleared): drop the link.
				db.CalendarTaskLinks.Remove(link);
				return;
			}

			if (fromGoogle)
			{
				// Google owns it, so Quanta may not delete it: put the note back from Google.
				var pathKey = await notes.CreateAsync(userId, vaultId, folder, list, remote, ct);
				link.PathKey = pathKey;
				link.Hash = Hash(remote);
				link.UpdatedAt = Now;
				result.Changed++;
				return;
			}

			// Quanta owns it and deleted it: take it out of Google too.
			await TryDeleteRemoteAsync(token, link.RemoteParent, link.RemoteId, ct);
			db.CalendarTaskLinks.Remove(link);
			result.Removed++;
			return;
		}

		// Gone in Google.
		if (remote is null)
		{
			if (fromGoogle)
			{
				// Google owns it and deleted it there: remove it from Quanta too (kept as a deleted file).
				await notes.DeleteAsync(userId, vaultId, link.PathKey, folder, list, ct);
				db.CalendarTaskLinks.Remove(link);
				result.Removed++;
				return;
			}

			// Quanta owns it, so put it back into Google.
			var id = await google.CreateAsync(token, ownListId, note, ct);
			link.RemoteId = id;
			link.RemoteParent = ownListId;
			link.Hash = Hash(note);
			link.UpdatedAt = Now;
			result.Changed++;
			return;
		}

		// On both sides. The owner's side wins: a task made in Google is shown in Quanta but not changed from there.
		var here = Hash(note);
		var there = Hash(remote);
		if (here == link.Hash && there == link.Hash)
		{
			result.Unchanged++;
			return;
		}

		if (fromGoogle)
		{
			await notes.ChangeAsync(userId, vaultId, link.PathKey, remote, ct);
			link.Hash = there;
		}
		else
		{
			await google.ChangeAsync(token, link.RemoteParent, link.RemoteId, note, ct);
			link.Hash = here;
		}

		link.UpdatedAt = Now;
		result.Changed++;
	}

	private async Task TryDeleteRemoteAsync(string token, string list, string id, CancellationToken ct)
	{
		if (id.Length == 0)
		{
			return;
		}

		try
		{
			await google.DeleteAsync(token, list, id, ct);
		}
		catch (CalendarProviderException e) when (e.Gone)
		{
			// Already gone at Google.
		}
	}

	private CalendarTaskLink Link(Guid userId, Guid vaultId, Guid accountId, string pathKey, string listId, string remoteId, string hash, string origin) => new()
	{
		Id = Guid.NewGuid(),
		UserId = userId,
		VaultId = vaultId,
		AccountId = accountId,
		PathKey = pathKey,
		Kind = Kind,
		RemoteParent = listId,
		RemoteId = remoteId,
		Hash = hash,
		Origin = origin,
		UpdatedAt = Now,
	};

	private static string ListTitle(string vaultName) => $"Quanta — {vaultName}";

	/// <summary>A task note's title is its file name, as the app shows it.</summary>
	private static string NoteName(string path)
	{
		var name = path[(path.LastIndexOf('/') + 1)..];
		return name.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? name[..^3] : name;
	}

	/// <summary>Only the day and whether it is done: a rename is seen by its path, not here, so the two titles never fight.</summary>
	private static string Hash(GoogleTask task) => Sha($"{task.Due:yyyy-MM-dd}\n{task.Done}");
	private static string Hash(GoogleTaskRow row) => Sha($"{row.Due:yyyy-MM-dd}\n{row.Done}");
	private static string Sha(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)));

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	private sealed class Counts
	{
		public int Added;
		public int Changed;
		public int Removed;
		public int Unchanged;
	}
}
