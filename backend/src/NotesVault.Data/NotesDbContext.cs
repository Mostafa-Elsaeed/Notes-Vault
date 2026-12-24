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
	public DbSet<ServerSetting> ServerSettings => Set<ServerSetting>();
	public DbSet<GitHubLink> GitHubLinks => Set<GitHubLink>();
	public DbSet<GitHubSyncedFile> GitHubSyncedFiles => Set<GitHubSyncedFile>();

	protected override void OnModelCreating(ModelBuilder builder)
	{
		base.OnModelCreating(builder);

		builder.Entity<Vault>(e =>
		{
			e.ToTable("vaults");
			e.Property(v => v.Name).HasMaxLength(200);
			e.HasIndex(v => new { v.OwnerId, v.Name }).IsUnique();
			e.HasOne(v => v.Owner).WithMany(u => u.Vaults).HasForeignKey(v => v.OwnerId).OnDelete(DeleteBehavior.Cascade);
		});

		builder.Entity<VaultEntry>(e =>
		{
			e.ToTable("vault_entries");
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
	}
}
