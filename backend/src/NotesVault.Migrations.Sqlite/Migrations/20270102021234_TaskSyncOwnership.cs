using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20270102021234_TaskSyncOwnership : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "Origin",
            table: "calendar_task_links",
            type: "TEXT",
            maxLength: 10,
            nullable: false,
            defaultValue: "quanta");

        migrationBuilder.CreateTable(
            name: "calendar_task_lists",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                UserId = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultId = table.Column<Guid>(type: "TEXT", nullable: false),
                AccountId = table.Column<Guid>(type: "TEXT", nullable: false),
                RemoteListId = table.Column<string>(type: "TEXT", maxLength: 1024, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_calendar_task_lists", x => x.Id);
                table.ForeignKey(
                    name: "FK_calendar_task_lists_AspNetUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_calendar_task_lists_calendar_accounts_AccountId",
                    column: x => x.AccountId,
                    principalTable: "calendar_accounts",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_calendar_task_lists_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_lists_AccountId_VaultId",
            table: "calendar_task_lists",
            columns: new[] { "AccountId", "VaultId" },
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_lists_UserId",
            table: "calendar_task_lists",
            column: "UserId");

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_lists_VaultId",
            table: "calendar_task_lists",
            column: "VaultId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "calendar_task_lists");

        migrationBuilder.DropColumn(
            name: "Origin",
            table: "calendar_task_links");
    }
}
