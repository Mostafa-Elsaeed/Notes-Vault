using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NotesVault.Migrations.Postgres.Migrations;

/// <inheritdoc />
public partial class _20261225195923_Handwriting : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(
            name: "ReadHandwriting",
            table: "AspNetUsers",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.CreateTable(
            name: "handwriting_files",
            columns: table => new
            {
                EntryId = table.Column<Guid>(type: "uuid", nullable: false),
                Version = table.Column<int>(type: "integer", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_handwriting_files", x => x.EntryId);
                table.ForeignKey(
                    name: "FK_handwriting_files_vault_entries_EntryId",
                    column: x => x.EntryId,
                    principalTable: "vault_entries",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "handwriting_parts",
            columns: table => new
            {
                EntryId = table.Column<Guid>(type: "uuid", nullable: false),
                Key = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                Page = table.Column<int>(type: "integer", nullable: false),
                Text = table.Column<string>(type: "text", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_handwriting_parts", x => new { x.EntryId, x.Key });
                table.ForeignKey(
                    name: "FK_handwriting_parts_handwriting_files_EntryId",
                    column: x => x.EntryId,
                    principalTable: "handwriting_files",
                    principalColumn: "EntryId",
                    onDelete: ReferentialAction.Cascade);
            });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "handwriting_parts");

        migrationBuilder.DropTable(
            name: "handwriting_files");

        migrationBuilder.DropColumn(
            name: "ReadHandwriting",
            table: "AspNetUsers");
    }
}
