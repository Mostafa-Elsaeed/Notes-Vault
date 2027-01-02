using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Calendars.Accounts;
using NotesVault.Api.Mcp;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Calendars.Sync;

/// <param name="NeedsSignIn">The Google account has to allow Tasks. Until then nothing was changed there.</param>
public record TaskSyncResult(int Added, int Changed, int Removed, int Unchanged, bool NeedsSignIn, string? Problem = null);

public record SyncTasksRequest(Guid VaultId);

/// <summary>
/// Puts a vault's task notes into a connected Google account and keeps them up to date.
/// This first step is one way (Quanta → Google) and only for dated tasks without a time, which become Google tasks.
/// </summary>
public class TaskSyncService(NotesDbContext db, TaskReader tasks, CalendarAccounts accounts, GoogleTasks google, TimeProvider time)
{
	private const string Kind = "task";

	public async Task<TaskSyncResult> SyncToGoogleAsync(Guid userId, Guid vaultId, CancellationToken ct)
	{
		if (!await db.Vaults.AsNoTracking().AnyAsync(v => v.Id == vaultId && v.OwnerId == userId, ct))
		{
			throw new VaultException(VaultError.NotFound, "This vault does not exist.");
		}

		var account = await db.CalendarAccounts.AsNoTracking()
			.Where(a => a.UserId == userId && a.Provider == GoogleCalendars.Provider)
			.OrderBy(a => a.CreatedAt).FirstOrDefaultAsync(ct)
			?? throw new VaultException(VaultError.BadRequest, "Connect a Google account first.");
		if (account.NeedsSignIn)
		{
			return new TaskSyncResult(0, 0, 0, 0, NeedsSignIn: true, "Sign in to Google again.");
		}

		// What the notes say now, by note, and what Google holds from before.
		// A task note's title is its file name (as the app shows it); its first line holds only the fields.
		var wanted = (await tasks.TasksAsync(vaultId, ct))
			.Select(t => (t.PathKey, Name: NoteName(t.Path), Task: TaskNote.Parse(t.Content)))
			.Where(t => t.Task is { Day: not null, Time: null } && t.Name.Length > 0)
			.ToDictionary(t => t.PathKey, t => new GoogleTask(t.Name, t.Task.Day!.Value, t.Task.Done));
		var links = await db.CalendarTaskLinks
			.Where(l => l.AccountId == account.Id && l.VaultId == vaultId && l.Kind == Kind).ToListAsync(ct);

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
			await PushAsync(token, userId, account.Id, vaultId, wanted, links, result, ct);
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

	private async Task PushAsync(string token, Guid userId, Guid accountId, Guid vaultId, Dictionary<string, GoogleTask> wanted, List<CalendarTaskLink> links, Counts result, CancellationToken ct)
	{
		var byPath = links.ToDictionary(l => l.PathKey);

		// Notes that no longer qualify (deleted, undated, given a time, or emptied): take them out of Google.
		foreach (var link in links.Where(l => !wanted.ContainsKey(l.PathKey)))
		{
			try
			{
				await google.DeleteAsync(token, link.RemoteParent, link.RemoteId, ct);
			}
			catch (CalendarProviderException e) when (e.Gone)
			{
				// Already gone at Google: removing the link is all that is left.
			}

			db.CalendarTaskLinks.Remove(link);
			result.Removed++;
		}

		foreach (var (pathKey, task) in wanted)
		{
			var hash = Hash(task);
			if (byPath.TryGetValue(pathKey, out var link) && link.Hash == hash)
			{
				result.Unchanged++;
			}
			else if (link is not null && await TryChangeAsync(token, link, task, ct))
			{
				link.Hash = hash;
				link.UpdatedAt = Now;
				result.Changed++;
			}
			else
			{
				// No link yet, or the task was deleted at Google: make it (again).
				var id = await google.CreateAsync(token, GoogleTasks.DefaultList, task, ct);
				if (link is not null)
				{
					db.CalendarTaskLinks.Remove(link);
				}

				db.CalendarTaskLinks.Add(new CalendarTaskLink
				{
					Id = Guid.NewGuid(),
					UserId = userId,
					VaultId = vaultId,
					AccountId = accountId,
					PathKey = pathKey,
					Kind = Kind,
					RemoteParent = GoogleTasks.DefaultList,
					RemoteId = id,
					Hash = hash,
					UpdatedAt = Now,
				});
				result.Added += link is null ? 1 : 0;
				result.Changed += link is null ? 0 : 1;
			}
		}
	}

	/// <returns>False when the task is no longer at Google, so it has to be made again.</returns>
	private async Task<bool> TryChangeAsync(string token, CalendarTaskLink link, GoogleTask task, CancellationToken ct)
	{
		try
		{
			await google.ChangeAsync(token, link.RemoteParent, link.RemoteId, task, ct);
			return true;
		}
		catch (CalendarProviderException e) when (e.Gone)
		{
			return false;
		}
	}

	/// <summary>The title of a task note is its file name without the ".md", like the app shows it.</summary>
	private static string NoteName(string path)
	{
		var name = path[(path.LastIndexOf('/') + 1)..];
		return name.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? name[..^3] : name;
	}

	/// <summary>Only what is sent to Google, so an unrelated edit to the note does not send it again.</summary>
	private static string Hash(GoogleTask task) =>
		Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{task.Title}\n{task.Due:yyyy-MM-dd}\n{task.Done}")));

	private DateTime Now => time.GetUtcNow().UtcDateTime;

	private sealed class Counts
	{
		public int Added;
		public int Changed;
		public int Removed;
		public int Unchanged;
	}
}
