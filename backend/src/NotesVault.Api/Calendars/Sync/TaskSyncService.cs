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

/// <summary>
/// Keeps a vault's dated tasks (without a time) and a connected Google account in step, both ways.
/// Who made a task decides who may delete it from the other side: a task made in Quanta is deleted only from Quanta,
/// one made in Google only from Google. Each vault has its own Google list, so vaults do not mix.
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

	private async Task ReconcileAsync(string token, Guid userId, Guid accountId, Vault vault, Counts result, CancellationToken ct)
	{
		var listId = await google.EnsureListAsync(token, ListTitle(vault.Name), ct);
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

		// Tasks still in an old list (before each vault had its own): take them out there, then remake them in the vault's list.
		foreach (var old in links.Where(l => l.RemoteParent != listId))
		{
			await TryDeleteRemoteAsync(token, old.RemoteParent, old.RemoteId, ct);
			old.RemoteId = "";
		}

		var remoteTasks = await google.ListAllAsync(token, listId, ct);
		var byId = remoteTasks.Where(g => g.Due is not null && g.Title.Length > 0).ToDictionary(g => g.Id);
		var byPath = links.ToDictionary(l => l.PathKey);
		var linked = links.Where(l => l.RemoteId.Length > 0).ToDictionary(l => l.RemoteId);

		// Every tracked task: reconcile the two sides.
		foreach (var link in links)
		{
			var note = wanted.TryGetValue(link.PathKey, out var w) ? (GoogleTask?)w : null;
			var remote = link.RemoteId.Length > 0 && byId.TryGetValue(link.RemoteId, out var g) ? g : null;
			var list = listByPath.GetValueOrDefault(link.PathKey, "Inbox");
			await ReconcileLinkAsync(token, userId, vault.Id, listId, folder, list, link, note, remote, result, ct);
		}

		// New in Quanta: a dated note that Google does not know yet.
		foreach (var (pathKey, task) in wanted.Where(t => !byPath.ContainsKey(t.Key)))
		{
			var id = await google.CreateAsync(token, listId, task, ct);
			db.CalendarTaskLinks.Add(Link(userId, vault.Id, accountId, pathKey, listId, id, Hash(task), FromQuanta));
			result.Added++;
		}

		// New in Google: a dated task made there becomes a note in the vault, in a list the person already uses.
		var intoList = listByPath.Values.FirstOrDefault() ?? "Inbox";
		foreach (var g in byId.Values.Where(g => !linked.ContainsKey(g.Id)))
		{
			var pathKey = await notes.CreateAsync(userId, vault.Id, folder, intoList, g, ct);
			db.CalendarTaskLinks.Add(Link(userId, vault.Id, accountId, pathKey, listId, g.Id, Hash(g), FromGoogle));
			result.Added++;
		}
	}

	private async Task ReconcileLinkAsync(string token, Guid userId, Guid vaultId, string listId, string folder, string list,
		CalendarTaskLink link, GoogleTask? note, GoogleTaskRow? remote, Counts result, CancellationToken ct)
	{
		// The note was deleted (or un-dated) in Quanta: Quanta says what exists, so take it out of Google too.
		if (note is null && link.RemoteId.Length > 0)
		{
			await TryDeleteRemoteAsync(token, link.RemoteParent, link.RemoteId, ct);
			db.CalendarTaskLinks.Remove(link);
			result.Removed++;
			return;
		}

		if (note is null)
		{
			// The note is gone and the remote was already cleared (an old-list task): drop the link.
			db.CalendarTaskLinks.Remove(link);
			return;
		}

		if (remote is null)
		{
			// The task is gone at Google. Who made it decides what that means.
			if (link.Origin == FromGoogle)
			{
				// Google made it and it was deleted there: remove it from Quanta too (kept as a deleted file).
				await notes.DeleteAsync(userId, vaultId, link.PathKey, folder, list, ct);
				db.CalendarTaskLinks.Remove(link);
				result.Removed++;
			}
			else
			{
				// Quanta made it: Quanta is the master, so put it back into Google.
				var id = await google.CreateAsync(token, listId, note, ct);
				link.RemoteId = id;
				link.RemoteParent = listId;
				link.Hash = Hash(note);
				link.UpdatedAt = Now;
				result.Changed++;
			}

			return;
		}

		var here = Hash(note);
		var there = Hash(remote);
		if (here == link.Hash && there == link.Hash)
		{
			result.Unchanged++;
			return;
		}

		// Whoever changed wins; if both did, the side that made the task wins.
		var quantaWins = there == link.Hash || (here != link.Hash && link.Origin == FromQuanta);
		if (quantaWins)
		{
			await google.ChangeAsync(token, listId, link.RemoteId, note, ct);
			link.Hash = here;
		}
		else
		{
			await notes.ChangeAsync(userId, vaultId, link.PathKey, remote, ct);
			link.Hash = there;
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
