using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261231155824_CalendarAccounts : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AlterColumn<string>(
            name: "EncryptedUrl",
            table: "calendar_feeds",
            type: "text",
            nullable: true,
            oldClrType: typeof(string),
            oldType: "text");

        migrationBuilder.AddColumn<Guid>(
            name: "AccountId",
            table: "calendar_feeds",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "CanChange",
            table: "calendar_feeds",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<string>(
            name: "RemoteId",
            table: "calendar_feeds",
            type: "text",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "calendar_accounts",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                Provider = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                Name = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                EncryptedToken = table.Column<string>(type: "text", nullable: false),
                NeedsSignIn = table.Column<bool>(type: "boolean", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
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
            type: "text",
            nullable: false,
            defaultValue: "",
            oldClrType: typeof(string),
            oldType: "text",
            oldNullable: true);
    }
}
