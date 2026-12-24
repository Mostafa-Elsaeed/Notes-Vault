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
	}
}
