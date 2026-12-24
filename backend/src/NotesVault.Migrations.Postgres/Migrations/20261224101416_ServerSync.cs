using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261224101416_ServerSync : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<Guid>(
            name: "SyncSource",
            table: "vaults",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "SyncStamp",
            table: "vaults",
            type: "timestamp with time zone",
            nullable: false,
            defaultValue: new DateTime(2000, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc)); // existing rows: older than any change, still sent on a first sync

        migrationBuilder.AddColumn<Guid>(
            name: "SyncSource",
            table: "vault_entries",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "SyncStamp",
            table: "vault_entries",
            type: "timestamp with time zone",
            nullable: false,
            defaultValue: new DateTime(2000, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc)); // existing rows: older than any change, still sent on a first sync

        migrationBuilder.AddColumn<Guid>(
            name: "SyncSource",
            table: "AspNetUsers",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "SyncStamp",
            table: "AspNetUsers",
            type: "timestamp with time zone",
            nullable: false,
            defaultValue: new DateTime(2000, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc)); // existing rows: older than any change, still sent on a first sync

        migrationBuilder.CreateTable(
            name: "peer_links",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                Direction = table.Column<int>(type: "integer", nullable: false),
                Url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                EncryptedKey = table.Column<string>(type: "text", nullable: true),
                KeyHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                RemoteServerId = table.Column<Guid>(type: "uuid", nullable: true),
                RemoteName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                IntervalMinutes = table.Column<int>(type: "integer", nullable: false),
                Cursors = table.Column<string>(type: "text", nullable: true),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                LastSyncAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                LastSyncOk = table.Column<bool>(type: "boolean", nullable: true),
                LastMessage = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_peer_links", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "peer_user_aliases",
            columns: table => new
            {
                AliasId = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_peer_user_aliases", x => x.AliasId);
            });

        migrationBuilder.CreateTable(
            name: "sync_tombstones",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Kind = table.Column<int>(type: "integer", nullable: false),
                EntityId = table.Column<Guid>(type: "uuid", nullable: false),
                VaultId = table.Column<Guid>(type: "uuid", nullable: true),
                Path = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: true),
                SyncStamp = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                SyncSource = table.Column<Guid>(type: "uuid", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_sync_tombstones", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "peer_entry_bases",
            columns: table => new
            {
                LinkId = table.Column<Guid>(type: "uuid", nullable: false),
                EntryId = table.Column<Guid>(type: "uuid", nullable: false),
                Hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                Path = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_peer_entry_bases", x => new { x.LinkId, x.EntryId });
                table.ForeignKey(
                    name: "FK_peer_entry_bases_peer_links_LinkId",
                    column: x => x.LinkId,
                    principalTable: "peer_links",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_vaults_SyncStamp",
            table: "vaults",
            column: "SyncStamp");

        migrationBuilder.CreateIndex(
            name: "IX_vault_entries_SyncStamp",
            table: "vault_entries",
            column: "SyncStamp");

        migrationBuilder.CreateIndex(
            name: "IX_AspNetUsers_SyncStamp",
            table: "AspNetUsers",
            column: "SyncStamp");

        migrationBuilder.CreateIndex(
            name: "IX_peer_links_KeyHash",
            table: "peer_links",
            column: "KeyHash",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_sync_tombstones_Kind_EntityId",
            table: "sync_tombstones",
            columns: new[] { "Kind", "EntityId" });

        migrationBuilder.CreateIndex(
            name: "IX_sync_tombstones_SyncStamp",
            table: "sync_tombstones",
            column: "SyncStamp");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "peer_entry_bases");

        migrationBuilder.DropTable(
            name: "peer_user_aliases");

        migrationBuilder.DropTable(
            name: "sync_tombstones");

        migrationBuilder.DropTable(
            name: "peer_links");

        migrationBuilder.DropIndex(
            name: "IX_vaults_SyncStamp",
            table: "vaults");

        migrationBuilder.DropIndex(
            name: "IX_vault_entries_SyncStamp",
            table: "vault_entries");

        migrationBuilder.DropIndex(
            name: "IX_AspNetUsers_SyncStamp",
            table: "AspNetUsers");

        migrationBuilder.DropColumn(
            name: "SyncSource",
            table: "vaults");

        migrationBuilder.DropColumn(
            name: "SyncStamp",
            table: "vaults");

        migrationBuilder.DropColumn(
            name: "SyncSource",
            table: "vault_entries");

        migrationBuilder.DropColumn(
            name: "SyncStamp",
            table: "vault_entries");

        migrationBuilder.DropColumn(
            name: "SyncSource",
            table: "AspNetUsers");

        migrationBuilder.DropColumn(
            name: "SyncStamp",
            table: "AspNetUsers");
    }
}
