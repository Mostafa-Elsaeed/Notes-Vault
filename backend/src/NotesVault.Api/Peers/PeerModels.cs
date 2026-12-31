using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>The four kinds of rows exchanged, in the order they are synced (parents before children).</summary>
public enum PeerTable
{
	Users,
	Vaults,
	Entries,
	Deletes,
}

/// <summary>
/// One changed row as it travels between servers. Which fields are set depends on <see cref="Type"/>:
/// "user", "vault", "entry" or "delete".
/// </summary>
public record PeerItem
{
	public required string Type { get; init; }
	public Guid Id { get; init; }

	/// <summary>When the sending server last wrote the row (its clock); decides "latest wins" for users and vaults.</summary>
	public DateTime Stamp { get; init; }

	// user
	public string? Email { get; init; }
	public string? PasswordHash { get; init; }
	public string? SecurityStamp { get; init; }
	public bool IsDisabled { get; init; }
	public DateTimeOffset? LockoutEnd { get; init; }
	public DateTime? CreatedAt { get; init; }

	// vault
	public Guid? OwnerId { get; init; }
	public string? Name { get; init; }

	/// <summary>Null from servers that do not know of it, and for vaults that were never arranged.</summary>
	public int? Position { get; init; }

	// entry
	public Guid? VaultId { get; init; }
	public string? Path { get; init; }
	public bool IsFolder { get; init; }
	public string? Text { get; init; }
	public byte[]? Bytes { get; init; }
	public string? Hash { get; init; }

	/// <summary>A file without its content, only to compare it by <see cref="Hash"/>.</summary>
	public bool Light { get; init; }

	public DateTime? ModifiedAt { get; init; }

	// delete
	public string? DeletedType { get; init; }

	/// <summary>Pushed entries: the content hash and path the sender last agreed on with the receiver.</summary>
	public string? BaseHash { get; init; }

	public string? BasePath { get; init; }
}

public record PeerPage(List<PeerItem> Items, long Next, bool More);

/// <param name="Full">One-way sync: part of a comparison of everything, not a new change.</param>
/// <param name="Force">One-way sync: undo what was changed on the receiving server.</param>
public record PeerApplyRequest(List<PeerItem> Items, bool Full = false, bool Force = false);

/// <summary>The end of a one-way sync. A revert also removes what only the receiving server has.</summary>
public record PeerFinishRequest(bool Revert);

/// <summary>Outcome of one pushed item: "applied", "conflict" (receiver changed it too) or "skipped".
/// One-way sync also has "held" (left as it is there) and "need" (send it with its content).</summary>
public record PeerItemResult(Guid Id, string Status, string? Hash = null, string? Path = null, string? Message = null)
{
	/// <summary>Already written to the database.</summary>
	[System.Text.Json.Serialization.JsonIgnore]
	public bool Saved { get; init; }
}

public record PeerApplyResponse(List<PeerItemResult> Results);

/// <param name="Flow">Which way changes go, seen from the server that says hello first. Null: it is too old to know.</param>
/// <param name="Mirrored">The answering server only receives, and knows what the other one has.</param>
public record PeerHello(Guid ServerId, string Name, string? Version = null, PeerFlow? Flow = null, bool Mirrored = false);

/// <summary>Per-table positions of an outgoing link, in ticks of the stamp clock of the side that owns the rows.</summary>
public class PeerCursors
{
	public Dictionary<PeerTable, long> Pull { get; set; } = new();
	public Dictionary<PeerTable, long> Push { get; set; } = new();
}

// ---------- admin API ----------

public record PeerLinkDto(
	Guid Id,
	string Name,
	string Direction,
	string? Url,
	string? RemoteName,
	int IntervalMinutes,
	long CreatedAt,
	long? LastSyncAt,
	bool? LastSyncOk,
	string? LastMessage,
	bool CanSteer,
	string Flow,
	bool FlowPending,
	LocalChanges? LocalChanges = null);

/// <summary>
/// The outgoing end asks for news every few seconds: only it can reach the other server, which may still want a sync
/// or another interval.
/// </summary>
/// <param name="IntervalMinutes">The interval that is in use.</param>
/// <param name="Done">The result of a sync that was asked for, as the outgoing end sees it.</param>
/// <param name="Error">Why that sync failed.</param>
public record PeerNewsRequest(int IntervalMinutes, PeerSyncResult? Done = null, string? Error = null, PeerFlow? Flow = null);

/// <param name="Flow">Which way changes should go, seen from the server that asks.</param>
/// <param name="Revert">The sync should also undo what was changed on the receiving server.</param>
public record PeerNews(int? IntervalMinutes, bool SyncNow, PeerFlow? Flow = null, bool Revert = false);

public record PeerOverviewDto(Guid ServerId, string ServerName, List<PeerLinkDto> Links);

public record ServerNameRequest(string? Name);

public record CreateKeyRequest(string? Name);

public record CreatedKeyDto(PeerLinkDto Link, string Key);

public record ConnectRequest(string? Url, string? Key, string? Name, int? IntervalMinutes, string? Flow = null);

/// <param name="Flow">"both", "receive" or "send", seen from this server.</param>
public record UpdatePeerRequest(string? Name, int? IntervalMinutes, string? Flow = null);

/// <param name="Accounts">Emails of accounts that were on both servers with different passwords: the other server's counts now.</param>
public record PeerSyncResult(int Received, int Sent, int Conflicts, List<string> Warnings, string Message, List<string> Accounts,
	bool Reverted = false)
{
	public static string Describe(int received, int sent, int conflicts, int skipped)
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
}

/// <summary>A sync that runs on its own, for a browser to ask about.</summary>
public record PeerSyncStatus(bool Running, int Received, int Sent, PeerSyncResult? Result = null, string? Error = null);
