using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Sqlite.Migrations;

/// <inheritdoc />
public partial class _20261229125104_Reminders : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "push_devices",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                UserId = table.Column<Guid>(type: "TEXT", nullable: false),
                Endpoint = table.Column<string>(type: "TEXT", maxLength: 2000, nullable: false),
                EndpointHash = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                EncryptedKeys = table.Column<string>(type: "TEXT", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_push_devices", x => x.Id);
                table.ForeignKey(
                    name: "FK_push_devices_AspNetUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AspNetUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "reminders",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                VaultId = table.Column<Guid>(type: "TEXT", nullable: false),
                At = table.Column<DateTime>(type: "TEXT", nullable: false),
                Title = table.Column<string>(type: "TEXT", maxLength: 300, nullable: false),
                Path = table.Column<string>(type: "TEXT", maxLength: 1024, nullable: false),
                SentAt = table.Column<DateTime>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_reminders", x => x.Id);
                table.ForeignKey(
                    name: "FK_reminders_vaults_VaultId",
                    column: x => x.VaultId,
                    principalTable: "vaults",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_push_devices_EndpointHash",
            table: "push_devices",
            column: "EndpointHash",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_push_devices_UserId",
            table: "push_devices",
            column: "UserId");

        migrationBuilder.CreateIndex(
            name: "IX_reminders_SentAt_At",
            table: "reminders",
            columns: new[] { "SentAt", "At" });

        migrationBuilder.CreateIndex(
            name: "IX_reminders_VaultId",
            table: "reminders",
            column: "VaultId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "push_devices");

        migrationBuilder.DropTable(
            name: "reminders");
    }
}
