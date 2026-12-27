using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261227114615_OneWaySync : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "Flow",
            table: "peer_links",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<bool>(
            name: "FlowPending",
            table: "peer_links",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<DateTime>(
            name: "MirroredAt",
            table: "peer_links",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "DeleteAfter",
            table: "AspNetUsers",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "kept_files",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                VaultId = table.Column<Guid>(type: "uuid", nullable: false),
                VaultName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                Path = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                Content = table.Column<string>(type: "text", nullable: true),
                BinaryContent = table.Column<byte[]>(type: "bytea", nullable: true),
                Size = table.Column<long>(type: "bigint", nullable: false),
                KeptAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                Reason = table.Column<int>(type: "integer", nullable: false)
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
