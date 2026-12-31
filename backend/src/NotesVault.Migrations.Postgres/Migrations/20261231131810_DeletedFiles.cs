using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261231131810_DeletedFiles : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "deleted_files",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                VaultId = table.Column<Guid>(type: "uuid", nullable: false),
                PathKey = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                DeletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                Belongings = table.Column<string>(type: "text", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_deleted_files", x => x.Id);
                table.ForeignKey(
                    name: "FK_deleted_files_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_deleted_files_DeletedAt",
            table: "deleted_files",
            column: "DeletedAt");

        migrationBuilder.CreateIndex(
            name: "IX_deleted_files_VaultId_PathKey",
            table: "deleted_files",
            columns: new[] { "VaultId", "PathKey" },
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "deleted_files");
    }
}
