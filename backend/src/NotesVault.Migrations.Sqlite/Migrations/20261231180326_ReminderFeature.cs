using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20261231180326_ReminderFeature : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "Feature",
            table: "reminders",
            type: "TEXT",
            maxLength: 40,
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "Feature",
            table: "reminders");
    }
}
