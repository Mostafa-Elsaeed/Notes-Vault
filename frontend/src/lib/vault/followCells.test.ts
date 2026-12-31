import { expect, it } from "vitest";
import * as changes from "@/lib/tableChanges";
import { vaultOf } from "@/lib/tasks/testVault";
import { readTables, writeTable } from "@/lib/tables";
import { followCellsElsewhere, takenBack } from "./followCells";

const NOTE = "<!-- table: Cards -->\n| Card | Limit |\n| - | - |\n| a | 5 |\n| b | 7 |\n\n| x |\n| - |\n| 1 |";
const usedIn = (...formulas: string[]) => `Text =[Note1].Cards!B2\n\n| A | B |\n| - | - |\n${formulas.map((f) => `| ${f} | 1 |`).join("\n")}`;

function setUp(formulas: string[]) {
  const notes: Record<string, string> = { "Note1.md": NOTE, "Use.md": usedIn(...formulas), "Other.md": usedIn("=B2", "=[Note2].Cards!B2"), "Note2.md": NOTE };
  const { vault, saves } = vaultOf(notes) as unknown as { vault: Record<string, unknown>; saves: never };
  const all = { ...vault, isClosed: () => false, getFirstLinkpathDest: (name: string) => (`${name}.md` in notes ? { path: `${name}.md` } : undefined) };
  const follow = (moved: Parameters<typeof followCellsElsewhere>[3]) => followCellsElsewhere(all as never, saves, "Note1.md", moved);
  return { notes, follow };
}
const among = { tables: readTables(NOTE), at: 0 };

it("changes the cells in the formulas of other notes, and nothing else", async () => {
  const { notes, follow } = setUp(["=[Note1].[Cards]!B3", "=sum(Note1.Cards!B2:B3)", "=[Note1].Cards!B2 + B2", "=[Note1].Table2!A2", "=sum([Note1].Cards!Limit)"]);
  const other = notes["Other.md"];
  expect(await follow({ ...among, moves: changes.addRow(among, 1).moves })).toEqual([]);
  expect(notes["Use.md"]).toBe(usedIn("=[Note1].[Cards]!B4", "=sum(Note1.Cards!B3:B4)", "=[Note1].Cards!B3 + B2", "=[Note1].Table2!A2", "=sum([Note1].Cards!Limit)"));
  expect(notes["Other.md"]).toBe(other);
});

it("goes back and forth with undoing, also for a cell that was deleted", async () => {
  const start = ["=[Note1].Cards!B2", "=[Note1].Cards!B3"];
  const { notes, follow } = setUp(start);
  const { tables, moves } = changes.removeRow(among, 1);
  const moved = { ...among, moves };
  const back = takenBack(moved, tables);
  for (let i = 0; i < 2; i++) {
    await follow(moved);
    expect(notes["Use.md"]).toBe(usedIn("=#gone", "=[Note1].Cards!B2"));
    await follow(back);
    expect(notes["Use.md"]).toBe(usedIn(...start));
  }
  expect(takenBack(back, among.tables)).toBe(moved);
});

it("takes back only the cells when the other note was changed since", async () => {
  const { notes, follow } = setUp(["=[Note1].Cards!A3"]);
  const { tables, moves } = changes.moveColumn(among, 0, 1);
  expect(writeTable(tables[0])).toContain("| Limit | Card |");
  const moved = { ...among, moves };
  await follow(moved);
  notes["Use.md"] += "\n\nmore";
  await follow(takenBack(moved, tables));
  expect(notes["Use.md"]).toBe(`${usedIn("=[Note1].Cards!A3")}\n\nmore`);
});

it("brings back the last row, after which nothing else moves", async () => {
  const start = ["=[Note1].Cards!B3"];
  const { notes, follow } = setUp(start);
  const { tables, moves } = changes.removeRow(among, 2);
  const moved = { ...among, moves };
  await follow(moved);
  expect(notes["Use.md"]).toBe(usedIn("=#gone"));
  await follow(takenBack(moved, tables));
  expect(notes["Use.md"]).toBe(usedIn(...start));
});
