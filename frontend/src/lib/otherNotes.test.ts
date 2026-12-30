import { expect, it } from "vitest";
import { choicesFor } from "@/components/editor/formulaHelp";
import { calculateAll, fillColumn, followCells } from "./formulas";
import { renderMarkdown } from "./markdown";
import { changeNotes, notesIn, notesOf } from "./otherNotes";
import { publicVault } from "./publicVault";
import { alone, type Notes } from "./tableNames";
import { readTables } from "./tables";

const CARDS = "<!-- table: Cards -->\n| Card | Limit |\n| - | - |\n| a | 5 |\n| b | =2*4 |\n| Total | =sum(Limit) |";
const files: Record<string, string> = { "Note1.md": CARDS, "Money/Trip 1.md": CARDS.replace("| 5 |", "| 50 |") };
/** Like the vault: found by its name. Folders that begin with "Locked" are locked. */
const vaultOf = (notes: Record<string, string>) => ({
  getFirstLinkpathDest: (name: string) => Object.keys(notes).flatMap((path) => (path === `${name}.md` || path.endsWith(`/${name}.md`) ? [{ path }] : []))[0],
  cachedRead: (path: string): string | undefined => notes[path],
  lockOf: (path: string) => (path.startsWith("Locked") ? path.split("/")[0] : null),
});
const inTable = (formula: string) => `| A | B |\n| - | - |\n| 1 | ${formula} |`;
const shown = (formula: string, { notes = files, path = "Here.md" } = {}) => calculateAll(readTables(inTable(formula)), { path, notes: notesOf(vaultOf(notes)) })[0].get("1,1")?.text;

it("uses the cells of a table in another note", () => {
  for (const formula of ["=[Note1].[Cards]!B2", "=Note1.Cards!B2", "=[Note1].Cards!b2", "=[Note1].Table1!B2", "=max([Note1].Cards!B2:B2)"]) expect(shown(formula), formula).toBe("5");
  expect(shown("=[Trip 1].Cards!B4*2 + A")).toBe("117");
  expect(shown("=sum([Note1].Cards!Limit) + sum([Trip 1].[Cards]!B2:B3)")).toBe("71");
  expect(shown("=[Note1].Cards!B4 & \" [x].y!A1\"")).toBe("13 [x].y!A1");
});

it("says what is wrong", () => {
  expect(shown("=[Gone].Cards!B2")).toBe("There is no note “Gone”");
  expect(shown("=[Gone].Cards!B2:B4")).toBe("There is no note “Gone”");
  expect(shown("=[Note1].Cars!B2")).toBe("There is no table “Cars” in “Note1”");
  expect(shown("=[Note1].Cards!B9")).toBe("There is no cell Cards!B9");
  expect(shown("=[Note1].Cards!")).toBe("Which cell? Such as [Note1].Cards!C5");
  expect(shown("=[Note1].Cards!Limit")).toMatch(/is a whole column/);
});

it("finds notes that need each other, and circles", () => {
  const notes = { "One.md": inTable("=[Two].Table1!B2+1"), "Two.md": inTable("=[Three].Table1!A2+1"), "Three.md": inTable("") };
  expect(shown("=[One].Table1!B2", { notes })).toBe("3");
  const circle = { "One.md": inTable("=[Here].Table1!B2"), "Here.md": inTable("old") };
  expect(shown("=[One].Table1!B2", { notes: circle })).toBe("This cell needs its own result");
  // The note as it is written now, and not as it was saved.
  expect(shown("=[Here].Table1!A2", { notes: { "Here.md": inTable("").replace("| 1 |", "| 9 |") } })).toBe("1");
});

it("keeps what is in a locked folder there", () => {
  const notes = { "Locked/Secret.md": CARDS };
  expect(shown("=[Secret].Cards!B2", { notes })).toBe("“Secret” is in a locked folder");
  expect(shown("=[Secret].Cards!B2", { notes, path: "Locked 2/Other.md" })).toBe("“Secret” is in a locked folder");
  expect(shown("=[Secret].Cards!B2", { notes, path: "Locked/Other.md" })).toBe("5");
  // Not through a third note, either.
  expect(shown("=[Between].Table1!B2", { notes: { ...notes, "Between.md": inTable("=[Secret].Cards!B2") } })).not.toBe("5");
});

it("shows results while reading, but not on a public page", () => {
  const text = inTable("=[Note1].Cards!B4");
  expect(renderMarkdown(text, "Here.md", vaultOf(files))).toContain(">13<");
  const page = renderMarkdown(text, "Here.md", publicVault({}, { files: [{ id: "n1", path: "Note1.md" } as never], links: { Note1: "n1" }, fileUrl: () => "" }));
  expect(page).toContain("From a note that is not on this page");
  expect(page).not.toContain("13");
});

it("stays the same when the own table changes", () => {
  const among = alone(readTables(inTable("=[Note1].Cards!B2+sum([Note1].Cards!A2:B2)+A2"))[0]);
  expect(followCells(among, { row: (at) => at + 1, column: (at) => at + 1 })[0].rows[1][1]).toBe("=[Note1].Cards!B2+sum([Note1].Cards!A2:B2)+B3");
});

it("goes on in the next rows, but not from a total", () => {
  const filled = (formula: string) => fillColumn({ ...alone(readTables(`${inTable(formula)}\n| 2 | |`)[0]), path: "Here.md", notes: notesOf(vaultOf(files)) }, 1, 1).rows[2][1];
  expect(filled("=[Note1].Cards!B2")).toBe("=[Note1].Cards!B3");
  expect(filled("=[Note1].Cards!B4")).toBe("=[Note1].Cards!B4");
});

it("changes only the names of notes in formulas", () => {
  const text = "=[A].[A]!C5\r\n|  A |=[A].[A]!C5 + sum(A.B!C1:C2) & \"[A].B!C1\" |\r\n| - | - |\r\n| [A].B!C1 | =[B].A!C1 |  ";
  expect(notesIn(text)).toEqual(["A", "B"]);
  expect(changeNotes(text, (name) => (name === "A" ? "New one" : null))).toBe("=[A].[A]!C5\r\n|  A |=[New one].[A]!C5 + sum([New one].B!C1:C2) & \"[A].B!C1\" |\r\n| - | - |\r\n| [A].B!C1 | =[B].A!C1 |  ");
  expect(changeNotes(text, () => "a]b")).toBe(text);
});

it("offers the notes, then their tables, then their cells", () => {
  const notes: Notes = { ...notesOf(vaultOf(files)), list: () => ["Note1", "Money/Trip 1"] };
  const texts = (before: string) => choicesFor({ ...alone(readTables(inTable(""))[0]), path: "Here.md", notes }, 1, 1, before)?.choices.map((c) => c.text);
  expect(texts("=")).not.toContain("[Note1].");
  expect(texts("=no")).toEqual(["not(", "[Note1]."]);
  expect(texts("=1+tr")).toEqual(["[Money/Trip 1]."]);
  expect(texts("=[Note1].")).toEqual(["Cards!"]);
  expect(texts("=[Note1].[Ca")).toEqual(["Cards!"]);
  expect(texts("=[Note1].Cards!")).toEqual(["B4"]);
  expect(texts("=sum([Note1].Cards!L")).toEqual(["Limit", "B4"]);
});
