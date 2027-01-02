using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace NotesVault.Data;

/// <summary>
/// Provider-neutral model. Only types and features that behave the same on SQLite and PostgreSQL are used:
/// no provider-specific column types, case-insensitivity handled through <see cref="VaultEntry.PathKey"/>.
/// </summary>
public class NotesDbContext(DbContextOptions<NotesDbContext> options)
	: IdentityDbContext<AppUser, IdentityRole<Guid>, Guid>(options)
{
	public DbSet<Vault> Vaults => Set<Vault>();
	public DbSet<VaultEntry> Entries => Set<VaultEntry>();
	public DbSet<EntryRevision> Revisions => Set<EntryRevision>();
	public DbSet<PublicShare> PublicShares => Set<PublicShare>();
	public DbSet<DeletedFile> DeletedFiles => Set<DeletedFile>();
	public DbSet<AiConnection> AiConnections => Set<AiConnection>();
	public DbSet<HandwritingFile> HandwritingFiles => Set<HandwritingFile>();
	public DbSet<HandwritingPart> HandwritingParts => Set<HandwritingPart>();
	public DbSet<McpKey> McpKeys => Set<McpKey>();
	public DbSet<EditSuggestion> EditSuggestions => Set<EditSuggestion>();
	public DbSet<VoiceJob> VoiceJobs => Set<VoiceJob>();
	public DbSet<ServerSetting> ServerSettings => Set<ServerSetting>();
	public DbSet<GitHubLink> GitHubLinks => Set<GitHubLink>();
	public DbSet<GitHubSyncedFile> GitHubSyncedFiles => Set<GitHubSyncedFile>();
	public DbSet<SyncTombstone> SyncTombstones => Set<SyncTombstone>();
	public DbSet<PeerLink> PeerLinks => Set<PeerLink>();
	public DbSet<PeerEntryBase> PeerEntryBases => Set<PeerEntryBase>();
	public DbSet<KeptFile> KeptFiles => Set<KeptFile>();
	public DbSet<PeerUserAlias> PeerUserAliases => Set<PeerUserAlias>();
	public DbSet<PushDevice> PushDevices => Set<PushDevice>();
	public DbSet<Reminder> Reminders => Set<Reminder>();
	public DbSet<UserPreference> UserPreferences => Set<UserPreference>();
	public DbSet<CalendarFeed> CalendarFeeds => Set<CalendarFeed>();
	public DbSet<CalendarAccount> CalendarAccounts => Set<CalendarAccount>();
	public DbSet<CalendarTaskLink> CalendarTaskLinks => Set<CalendarTaskLink>();
	public DbSet<CalendarTaskList> CalendarTaskLists => Set<CalendarTaskList>();

	/// <summary>
	/// Set while applying changes received from a linked server: rows written are marked as coming from that link,
	/// so they are not sent straight back to it.
	/// </summary>
	public Guid? ApplyingFromPeer { get; set; }

	/// <summary>
	/// Rows written while applying peer changes that end up different from what the peer sent (merged, moved, conflict
	/// copies): they are marked as local edits so they flow back to that peer too.
	/// </summary>
	public HashSet<Guid> SendBack { get; } = [];

	/// <summary>User properties that server sync copies; other changes (last seen, failed logins) stay local.</summary>
	private static readonly HashSet<string> SyncedUserProperties =
	[
		nameof(AppUser.UserName), nameof(AppUser.NormalizedUserName), nameof(AppUser.Email), nameof(AppUser.NormalizedEmail),
		nameof(AppUser.EmailConfirmed), nameof(AppUser.PasswordHash), nameof(AppUser.SecurityStamp),
		nameof(AppUser.IsDisabled), nameof(AppUser.SyncSource),
	];

	public override int SaveChanges(bool acceptAllChangesOnSuccess)
	{
		StampSyncChanges();
		return base.SaveChanges(acceptAllChangesOnSuccess);
	}

	public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
	{
		StampSyncChanges();
		return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
	}

	/// <summary>Stamps changed users, vaults and files, and records deletions as tombstones, for server sync.</summary>
	private void StampSyncChanges()
	{
		var now = DateTime.UtcNow;
		foreach (var entry in ChangeTracker.Entries<ISyncTracked>().ToList())
		{
			switch (entry.State)
			{
				case EntityState.Added:
				case EntityState.Modified when entry.Entity is not AppUser
					|| entry.Properties.Any(p => p.IsModified && SyncedUserProperties.Contains(p.Metadata.Name)):
					entry.Entity.SyncStamp = now;
					entry.Entity.SyncSource = SendBack.Contains(entry.Entity.Id) ? null : ApplyingFromPeer;
					break;
				case EntityState.Deleted when entry.Entity is AppUser { DemoUntil: not null }:
					break; // other servers never had it
				case EntityState.Deleted:
					var kind = entry.Entity switch
					{
						AppUser => SyncKind.User,
						Vault => SyncKind.Vault,
						_ => SyncKind.Entry,
					};
					Add(new SyncTombstone
					{
						Id = Guid.NewGuid(), Kind = kind, EntityId = entry.Entity.Id, SyncStamp = now, SyncSource = ApplyingFromPeer,
						VaultId = (entry.Entity as VaultEntry)?.VaultId, Path = (entry.Entity as VaultEntry)?.Path,
					});
					break;
			}
		}
	}

	protected override void OnModelCreating(ModelBuilder builder)
	{
		base.OnModelCreating(builder);

		builder.Entity<AppUser>(e => 
		{
			e.HasIndex(u => u.SyncStamp);
			e.HasIndex(u => u.DemoUntil);
		});

		builder.Entity<Vault>(e =>
		{
			e.ToTable("vaults");
			e.HasIndex(v => v.SyncStamp);
			e.Property(v => v.Name).HasMaxLength(200);
			e.HasIndex(v => new { v.OwnerId, v.Name }).IsUnique();
			e.HasOne(v => v.Owner).WithMany(u => u.Vaults).HasForeignKey(v => v.OwnerId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<VaultEntry>(e =>
		{
			e.ToTable("vault_entries");
			e.HasIndex(x => x.SyncStamp);
			e.Property(x => x.Path).HasMaxLength(1024);
			e.Property(x => x.PathKey).HasMaxLength(1024);
			e.Property(x => x.Version).IsConcurrencyToken();
			e.HasIndex(x => new { x.VaultId, x.PathKey }).IsUnique();
			e.HasOne(x => x.Vault).WithMany(v => v.Entries).HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<EntryRevision>(e =>
		{
			e.ToTable("entry_revisions");
			e.HasIndex(x => new { x.EntryId, x.CreatedAt });
			e.HasOne(x => x.Entry).WithMany(x => x.Revisions).HasForeignKey(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<PublicShare>(e =>
		{
			e.ToTable("public_shares");
			e.Property(x => x.Token).HasMaxLength(64);
			e.HasIndex(x => x.Token).IsUnique();
			e.HasIndex(x => x.EntryId).IsUnique();
			e.HasOne(x => x.Entry).WithOne().HasForeignKey<PublicShare>(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<DeletedFile>(e =>
		{
			e.ToTable("deleted_files");
			e.Property(x => x.PathKey).HasMaxLength(1024);
			e.HasIndex(x => new { x.VaultId, x.PathKey }).IsUnique();
			e.HasIndex(x => x.DeletedAt);
			e.HasOne<Vault>().WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<HandwritingFile>(e =>
		{
			e.ToTable("handwriting_files");
			e.HasKey(x => x.EntryId);
			e.HasOne(x => x.Entry).WithOne().HasForeignKey<HandwritingFile>(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
			e.HasMany(x => x.Parts).WithOne().HasForeignKey(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<HandwritingPart>(e =>
		{
			e.ToTable("handwriting_parts");
			e.HasKey(x => new { x.EntryId, x.Key });
			e.Property(x => x.Key).HasMaxLength(64);
		});

		builder.Entity<AiConnection>(e =>
		{
			e.ToTable("ai_connections");
			e.Property(x => x.Id).ValueGeneratedNever();
			e.Property(x => x.Provider).HasMaxLength(20);
			e.Property(x => x.BaseUrl).HasMaxLength(500);
			e.Property(x => x.Model).HasMaxLength(200);
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<McpKey>(e =>
		{
			e.ToTable("mcp_keys");
			e.Property(x => x.Name).HasMaxLength(100);
			e.Property(x => x.KeyHash).HasMaxLength(64);
			e.HasIndex(x => x.KeyHash).IsUnique();
			e.HasOne(x => x.Vault).WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<EditSuggestion>(e =>
		{
			e.ToTable("edit_suggestions");
			e.Property(x => x.Path).HasMaxLength(1024);
			e.Property(x => x.Reason).HasMaxLength(500);
			e.Property(x => x.App).HasMaxLength(100);
			e.HasOne(x => x.Vault).WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne(x => x.Entry).WithMany().HasForeignKey(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<VoiceJob>(e =>
		{
			e.ToTable("voice_jobs");
			e.Property(x => x.Id).ValueGeneratedNever();
			e.Property(x => x.AudioPath).HasMaxLength(1024);
			e.Property(x => x.NotePath).HasMaxLength(1024);
			e.Property(x => x.TranscriptPath).HasMaxLength(1024);
			e.Property(x => x.Language).HasMaxLength(10);
			e.Property(x => x.Status).HasMaxLength(20);
			e.Property(x => x.Message).HasMaxLength(1000);
			e.HasIndex(x => new { x.Status, x.CreatedAt });
			e.HasOne(x => x.Vault).WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<ServerSetting>(e =>
		{
			e.ToTable("server_settings");
			e.HasKey(x => x.Key);
			e.Property(x => x.Key).HasMaxLength(100);
		});

		builder.Entity<GitHubLink>(e =>
		{
			e.ToTable("github_links");
			e.HasKey(x => x.VaultId);
			e.Property(x => x.Owner).HasMaxLength(100);
			e.Property(x => x.Repo).HasMaxLength(100);
			e.Property(x => x.Branch).HasMaxLength(255);
			e.Property(x => x.LastCommitSha).HasMaxLength(64);
			e.Property(x => x.LastMessage).HasMaxLength(2000);
			e.HasOne(x => x.Vault).WithOne().HasForeignKey<GitHubLink>(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<GitHubSyncedFile>(e =>
		{
			e.ToTable("github_synced_files");
			e.HasKey(x => new { x.VaultId, x.PathKey });
			e.Property(x => x.PathKey).HasMaxLength(1024);
			e.Property(x => x.BlobSha).HasMaxLength(64);
			e.HasOne<GitHubLink>().WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<SyncTombstone>(e =>
		{
			e.ToTable("sync_tombstones");
			e.HasIndex(x => x.SyncStamp);
			e.HasIndex(x => new { x.Kind, x.EntityId });
			e.Property(x => x.Path).HasMaxLength(1024);
		});

		builder.Entity<PeerLink>(e =>
		{
			e.ToTable("peer_links");
			e.Property(x => x.Name).HasMaxLength(200);
			e.Property(x => x.Url).HasMaxLength(500);
			e.Property(x => x.KeyHash).HasMaxLength(64);
			e.Property(x => x.RemoteName).HasMaxLength(200);
			e.Property(x => x.LastMessage).HasMaxLength(2000);
			e.HasIndex(x => x.KeyHash).IsUnique();
		});

		builder.Entity<PeerEntryBase>(e =>
		{
			e.ToTable("peer_entry_bases");
			e.HasKey(x => new { x.LinkId, x.EntryId });
			e.Property(x => x.Hash).HasMaxLength(64);
			e.Property(x => x.Path).HasMaxLength(1024);
			e.HasOne<PeerLink>().WithMany().HasForeignKey(x => x.LinkId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<KeptFile>(e =>
		{
			e.ToTable("kept_files");
			e.Property(x => x.VaultName).HasMaxLength(200);
			e.Property(x => x.Path).HasMaxLength(1024);
			e.HasIndex(x => new { x.OwnerId, x.KeptAt });
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<PeerUserAlias>(e =>
		{
			e.ToTable("peer_user_aliases");
			e.HasKey(x => x.AliasId);
		});

		builder.Entity<PushDevice>(e =>
		{
			e.ToTable("push_devices");
			e.Property(x => x.Endpoint).HasMaxLength(2000);
			e.Property(x => x.EndpointHash).HasMaxLength(64);
			e.HasIndex(x => x.EndpointHash).IsUnique();
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<UserPreference>(e =>
		{
			e.ToTable("user_preferences");
			e.HasKey(x => new { x.UserId, x.Name });
			e.Property(x => x.Name).HasMaxLength(40);
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<CalendarFeed>(e =>
		{
			e.ToTable("calendar_feeds");
			e.Property(x => x.Name).HasMaxLength(100);
			e.Property(x => x.Color).HasMaxLength(20);
			e.Property(x => x.Host).HasMaxLength(255);
			e.HasIndex(x => x.UserId);
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne<CalendarAccount>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<CalendarAccount>(e =>
		{
			e.ToTable("calendar_accounts");
			e.Property(x => x.Provider).HasMaxLength(20);
			e.Property(x => x.Name).HasMaxLength(255);
			e.HasIndex(x => x.UserId);
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<CalendarTaskLink>(e =>
		{
			e.ToTable("calendar_task_links");
			e.Property(x => x.PathKey).HasMaxLength(1024);
			e.Property(x => x.Kind).HasMaxLength(10);
			e.Property(x => x.RemoteParent).HasMaxLength(1024);
			e.Property(x => x.RemoteId).HasMaxLength(1024);
			e.Property(x => x.Hash).HasMaxLength(64);
			e.Property(x => x.Origin).HasMaxLength(10);
			// One link per note per account, and all of a vault's are read together.
			e.HasIndex(x => new { x.AccountId, x.VaultId, x.PathKey }).IsUnique();
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne<CalendarAccount>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne<Vault>().WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<CalendarTaskList>(e =>
		{
			e.ToTable("calendar_task_lists");
			e.Property(x => x.RemoteListId).HasMaxLength(1024);
			// One list per vault per account.
			e.HasIndex(x => new { x.AccountId, x.VaultId }).IsUnique();
			e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne<CalendarAccount>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Cascade);
			e.HasOne<Vault>().WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<Reminder>(e =>
		{
			e.ToTable("reminders");
			e.Property(x => x.Title).HasMaxLength(300);
			e.Property(x => x.Path).HasMaxLength(1024);
			e.Property(x => x.Feature).HasMaxLength(40);
			e.HasIndex(x => new { x.SentAt, x.At });
			e.HasOne(x => x.Vault).WithMany().HasForeignKey(x => x.VaultId).OnDelete(DeleteBehavior.Cascade);
		});
	}
}
