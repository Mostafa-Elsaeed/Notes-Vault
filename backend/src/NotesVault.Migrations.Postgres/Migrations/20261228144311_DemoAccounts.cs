using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261228144311_DemoAccounts : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<DateTime>(
            name: "DemoUntil",
            table: "AspNetUsers",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_AspNetUsers_DemoUntil",
            table: "AspNetUsers",
            column: "DemoUntil");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_AspNetUsers_DemoUntil",
            table: "AspNetUsers");

        migrationBuilder.DropColumn(
            name: "DemoUntil",
            table: "AspNetUsers");
    }
}
