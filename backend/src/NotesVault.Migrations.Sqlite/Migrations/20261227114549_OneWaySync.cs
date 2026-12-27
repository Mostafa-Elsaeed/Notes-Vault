using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20261227114549_OneWaySync : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "Flow",
            table: "peer_links",
            type: "INTEGER",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<bool>(
            name: "FlowPending",
            table: "peer_links",
            type: "INTEGER",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<DateTime>(
            name: "MirroredAt",
            table: "peer_links",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "DeleteAfter",
            table: "AspNetUsers",
            type: "TEXT",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "kept_files",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                OwnerId = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultId = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultName = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
                Path = table.Column<string>(type: "TEXT", maxLength: 1024, nullable: false),
                Content = table.Column<string>(type: "TEXT", nullable: true),
                BinaryContent = table.Column<byte[]>(type: "BLOB", nullable: true),
                Size = table.Column<long>(type: "INTEGER", nullable: false),
                KeptAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                Reason = table.Column<int>(type: "INTEGER", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_kept_files", x => x.Id);
                table.ForeignKey(
                    name: "FK_kept_files_AspNetUsers_OwnerId",
                    column: x => x.OwnerId,
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_kept_files_OwnerId_KeptAt",
            table: "kept_files",
            columns: new[] { "OwnerId", "KeptAt" });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "kept_files");

        migrationBuilder.DropColumn(
            name: "Flow",
            table: "peer_links");

        migrationBuilder.DropColumn(
            name: "FlowPending",
            table: "peer_links");

        migrationBuilder.DropColumn(
            name: "MirroredAt",
            table: "peer_links");

        migrationBuilder.DropColumn(
            name: "DeleteAfter",
            table: "AspNetUsers");
    }
}
