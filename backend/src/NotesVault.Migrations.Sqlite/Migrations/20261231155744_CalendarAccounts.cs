using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20261231155744_CalendarAccounts : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AlterColumn<string>(
            name: "EncryptedUrl",
            table: "calendar_feeds",
            type: "TEXT",
            nullable: true,
            oldClrType: typeof(string),
            oldType: "TEXT");

        migrationBuilder.AddColumn<Guid>(
            name: "AccountId",
            table: "calendar_feeds",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "CanChange",
            table: "calendar_feeds",
            type: "INTEGER",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<string>(
            name: "RemoteId",
            table: "calendar_feeds",
            type: "TEXT",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "calendar_accounts",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                UserId = table.Column<Guid>(type: "TEXT", nullable: false),
                Provider = table.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
                Name = table.Column<string>(type: "TEXT", maxLength: 255, nullable: false),
                EncryptedToken = table.Column<string>(type: "TEXT", nullable: false),
                NeedsSignIn = table.Column<bool>(type: "INTEGER", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_calendar_accounts", x => x.Id);
                table.ForeignKey(
                    name: "FK_calendar_accounts_AspNetUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_calendar_feeds_AccountId",
            table: "calendar_feeds",
            column: "AccountId");

        migrationBuilder.CreateIndex(
            name: "IX_calendar_accounts_UserId",
            table: "calendar_accounts",
            column: "UserId");

        migrationBuilder.AddForeignKey(
            name: "FK_calendar_feeds_calendar_accounts_AccountId",
            table: "calendar_feeds",
            column: "AccountId",
            principalTable: "calendar_accounts",
            principalColumn: "Id",
            onDelete: ReferentialAction.Cascade);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropForeignKey(
            name: "FK_calendar_feeds_calendar_accounts_AccountId",
            table: "calendar_feeds");

        migrationBuilder.DropTable(
            name: "calendar_accounts");

        migrationBuilder.DropIndex(
            name: "IX_calendar_feeds_AccountId",
            table: "calendar_feeds");

        migrationBuilder.DropColumn(
            name: "AccountId",
            table: "calendar_feeds");

        migrationBuilder.DropColumn(
            name: "CanChange",
            table: "calendar_feeds");

        migrationBuilder.DropColumn(
            name: "RemoteId",
            table: "calendar_feeds");

        migrationBuilder.AlterColumn<string>(
            name: "EncryptedUrl",
            table: "calendar_feeds",
            type: "TEXT",
            nullable: false,
            defaultValue: "",
            oldClrType: typeof(string),
            oldType: "TEXT",
            oldNullable: true);
    }
}
