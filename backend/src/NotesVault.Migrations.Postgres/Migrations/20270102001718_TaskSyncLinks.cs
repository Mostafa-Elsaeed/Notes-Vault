using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20270102001718_TaskSyncLinks : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "calendar_task_links",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                VaultId = table.Column<Guid>(type: "uuid", nullable: false),
                AccountId = table.Column<Guid>(type: "uuid", nullable: false),
                PathKey = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                Kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                RemoteParent = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                RemoteId = table.Column<string>(type: "character varying(1024)", maxLength: 1024, nullable: false),
                Hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_calendar_task_links", x => x.Id);
                table.ForeignKey(
                    name: "FK_calendar_task_links_AspNetUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_calendar_task_links_calendar_accounts_AccountId",
                    column: x => x.AccountId,
                    principalTable: "calendar_accounts",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_calendar_task_links_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_links_AccountId_VaultId_PathKey",
            table: "calendar_task_links",
            columns: new[] { "AccountId", "VaultId", "PathKey" },
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_links_UserId",
            table: "calendar_task_links",
            column: "UserId");

        migrationBuilder.CreateIndex(
            name: "IX_calendar_task_links_VaultId",
            table: "calendar_task_links",
            column: "VaultId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "calendar_task_links");
    }
}
