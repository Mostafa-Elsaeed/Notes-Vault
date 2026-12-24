using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20261224160536_ConnectedApps : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "edit_suggestions",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultId = table.Column<Guid>(type: "TEXT", nullable: false),
                EntryId = table.Column<Guid>(type: "TEXT", nullable: true),
                Path = table.Column<string>(type: "TEXT", maxLength: 1024, nullable: false),
                OldText = table.Column<string>(type: "TEXT", nullable: true),
                NewText = table.Column<string>(type: "TEXT", nullable: false),
                Reason = table.Column<string>(type: "TEXT", maxLength: 500, nullable: true),
                App = table.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
                CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_edit_suggestions", x => x.Id);
                table.ForeignKey(
                    name: "FK_edit_suggestions_vault_entries_EntryId",
                    column: x => x.EntryId,
                    principalTable: "vault_entries",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_edit_suggestions_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "mcp_keys",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultId = table.Column<Guid>(type: "TEXT", nullable: false),
                Name = table.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
                KeyHash = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                CanSuggest = table.Column<bool>(type: "INTEGER", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                LastUsedAt = table.Column<DateTime>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_mcp_keys", x => x.Id);
                table.ForeignKey(
                    name: "FK_mcp_keys_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_edit_suggestions_EntryId",
            table: "edit_suggestions",
            column: "EntryId");

        migrationBuilder.CreateIndex(
            name: "IX_edit_suggestions_VaultId",
            table: "edit_suggestions",
            column: "VaultId");

        migrationBuilder.CreateIndex(
            name: "IX_mcp_keys_KeyHash",
            table: "mcp_keys",
            column: "KeyHash",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_mcp_keys_VaultId",
            table: "mcp_keys",
            column: "VaultId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "edit_suggestions");

        migrationBuilder.DropTable(
            name: "mcp_keys");
    }
}
