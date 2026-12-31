using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using NotesVault.Api.Vaults;
using NotesVault.Data;

namespace NotesVault.Api.Peers;

/// <summary>What an admin does with links: makes, changes and removes them. Nothing is synced here.</summary>
public class PeerLinkService(NotesDbContext db, PeerIdentity identity, PeerClients clients, PeerBases bases, PeerApplier applier,
	PeerRequests requests, TimeProvider time)
{
	private DateTime Now => time.GetUtcNow().UtcDateTime;

	/// <param name="viewer">The admin who looks: only their own files are named among the changes made here.</param>
	public async Task<PeerOverviewDto> OverviewAsync(CancellationToken ct, Guid viewer = default)
	{
		var hello = await identity.HelloAsync(ct);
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
		await identity.RenameAsync(name, ct);
		return await OverviewAsync(ct);
	}

	/// <summary>Issues a key another server can use to link to this one. The key is returned once and only its hash is kept.</summary>
	public async Task<CreatedKeyDto> CreateKeyAsync(string? name, CancellationToken ct)
	{
		var key = "nvp_" + Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', 'A').Replace('/', 'B').TrimEnd('=');
		var link = new PeerLink
		{
			Id = Guid.NewGuid(),
			Name = PeerIdentity.CleanName(name, "Linked server"),
			Direction = PeerDirection.Incoming,
			KeyHash = IssuedKey.Hash(key),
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
			EncryptedKey = clients.Encrypt(key),
			IntervalMinutes = interval,
			Flow = ParseFlow(request.Flow ?? "both"),
			CreatedAt = Now,
		};

		PeerHello remote;
		try
		{
			remote = await clients.GreetAsync(link, ct);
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
		link.Name = PeerIdentity.CleanName(request.Name, remote.Name);
		db.PeerLinks.Add(link);
		await db.SaveChangesAsync(ct);
		return ToDto(link);
	}

	public async Task<PeerLinkDto> UpdateAsync(Guid id, UpdatePeerRequest request, CancellationToken ct)
	{
		var link = await FindAsync(id, ct);
		if (request.Name is not null)
		{
			link.Name = PeerIdentity.CleanName(request.Name, link.Name);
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
			await bases.SetFlowAsync(link, flow, ct);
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

	public async Task DeleteAsync(Guid id, CancellationToken ct)
	{
		db.PeerLinks.Remove(await FindAsync(id, ct));
		await db.SaveChangesAsync(ct);
	}

	public Task<bool> IsIncomingAsync(Guid id, CancellationToken ct) =>
		db.PeerLinks.AnyAsync(l => l.Id == id && l.Direction == PeerDirection.Incoming, ct);

	public async Task<PeerLink> FindAsync(Guid id, CancellationToken ct) =>
		await db.PeerLinks.FirstOrDefaultAsync(l => l.Id == id, ct)
		?? throw new VaultException(VaultError.NotFound, "Linked server not found.");

	private static PeerFlow ParseFlow(string flow) => flow switch
	{
		"both" => PeerFlow.Both,
		"receive" => PeerFlow.Receive,
		"send" => PeerFlow.Send,
		_ => throw new VaultException(VaultError.BadRequest, "The direction must be both, receive or send."),
	};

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

	private PeerLinkDto ToDto(PeerLink l) => new(
		l.Id,
		l.Name,
		l.Direction == PeerDirection.Outgoing ? "outgoing" : "incoming",
		l.Url,
		l.RemoteName,
		l.IntervalMinutes,
		l.CreatedAt.ToUnixMs(),
		l.LastSyncAt?.ToUnixMs(),
		l.LastSyncOk,
		l.LastMessage,
		l.Direction == PeerDirection.Outgoing || requests.Listens(l.Id),
		l.Flow.ToString().ToLowerInvariant(),
		l.FlowPending);
}
