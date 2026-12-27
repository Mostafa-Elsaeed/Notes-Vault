using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261227112148_SharedSyncTime : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "WantedInterval",
            table: "peer_links",
            type: "integer",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "WantedInterval",
            table: "peer_links");
    }
}
