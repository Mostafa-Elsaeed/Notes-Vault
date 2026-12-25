using System.Threading.Channels;
using NotesVault.Api.Vaults;

namespace NotesVault.Api.Live;

public record RenamedDto(string From, string To);

/// <param name="At">The state of the vault after this change. A client sends the last one it knows when it connects again.</param>
/// <param name="Changed">New and changed items, without their content.</param>
/// <param name="Relist">Something was removed, or too much has changed to list it: get the list of files again.</param>
public record VaultChange(string At, IReadOnlyList<EntryStatDto> Changed, IReadOnlyList<RenamedDto> Renamed, bool Relist);

/// <summary>
/// Tells open apps what has changed in a vault. Only in memory: after a restart, or when a client was away, it gets the
/// list of files again.
/// </summary>
public sealed class VaultFeed
{
	/// <summary>More changes at once (a first sync, for example) are not listed one by one.</summary>
	public const int MaxListed = 200;

	private const int MaxWaiting = 100;

	private readonly string _run = Guid.NewGuid().ToString("N")[..12];
	private readonly Lock _lock = new();
	private readonly Dictionary<Guid, Topic> _topics = [];

	private sealed class Topic
	{
		public long Count;
		public readonly List<Channel<VaultChange>> Listeners = [];
	}

	public sealed class Subscription(string at, ChannelReader<VaultChange> changes, Action stop) : IDisposable
	{
		/// <summary>The state of the vault when the subscription started.</summary>
		public string At => at;

		/// <summary>Ends when the listener is too slow.</summary>
		public ChannelReader<VaultChange> Changes => changes;

		public void Dispose() => stop();
	}

	public Subscription Subscribe(Guid vaultId)
	{
		var channel = Channel.CreateBounded<VaultChange>(MaxWaiting);
		lock (_lock)
		{
			var topic = TopicOf(vaultId);
			topic.Listeners.Add(channel);
			return new Subscription(At(topic), channel.Reader, () =>
			{
				lock (_lock)
				{
					topic.Listeners.Remove(channel);
				}
			});
		}
	}

	public void Publish(Guid vaultId, IReadOnlyList<EntryStatDto> changed, IReadOnlyList<RenamedDto> renamed, bool relist)
	{
		lock (_lock)
		{
			var topic = TopicOf(vaultId);
			topic.Count++;
			var tooMany = changed.Count > MaxListed;
			var change = new VaultChange(At(topic), tooMany ? [] : changed, tooMany ? [] : renamed, relist || tooMany);
			foreach (var listener in topic.Listeners)
			{
				if (!listener.Writer.TryWrite(change))
				{
					listener.Writer.TryComplete();
				}
			}
		}
	}

	private Topic TopicOf(Guid vaultId)
	{
		if (!_topics.TryGetValue(vaultId, out var topic))
		{
			_topics[vaultId] = topic = new Topic();
		}

		return topic;
	}

	private string At(Topic topic) => $"{_run}-{topic.Count}";
}
