using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261224095859_GitHubSync : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "github_links",
            columns: table => new
            {
                VaultId = table.Column<Guid>(type: "uuid", nullable: false),
                Owner = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                Repo = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                Branch = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                EncryptedToken = table.Column<string>(type: "text", nullable: false),
                IntervalMinutes = table.Column<int>(type: "integer", nullable: false),
                LastCommitSha = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                LastSyncAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                LastSyncOk = table.Column<bool>(type: "boolean", nullable: true),
                LastMessage = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_github_links", x => x.VaultId);
                table.ForeignKey(
                    name: "FK_github_links_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "github_synced_files",
            columns: table => new
            {
                VaultId = table.Column<Guid>(type: "uuid", nullable: false),
                PathKey = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                BlobSha = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_github_synced_files", x => new { x.VaultId, x.PathKey });
                table.ForeignKey(
                    name: "FK_github_synced_files_github_links_VaultId",
                    column: x => x.VaultId,
                    principalTable: "github_links",
                    principalColumn: "VaultId",
                    onDelete: ReferentialAction.Cascade);
            });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "github_synced_files");

        migrationBuilder.DropTable(
            name: "github_links");
    }
}
