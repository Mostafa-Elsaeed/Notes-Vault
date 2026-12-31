import { expect, it } from "vitest";
import { calculate } from "./formulas";
import * as changes from "./tableChanges";
import { alone } from "./tableNames";
import { parseTable, type Table } from "./tables";

const table = parseTable("| n | x | twice |\n| - | - | - |\n| a | 3 | =B2*2 |\n| b | 1 | =B3*2 |\n| c | 2 | =B4*2 |");
/** The changes, for a table that is the only one of its note. */
const only = <T extends unknown[]>(work: (among: ReturnType<typeof alone>, ...rest: T) => changes.Changed) => (t: Table, ...rest: T) => work(alone(t), ...rest).tables[0];
const [addRow, addColumn, removeRow, removeColumn] = [changes.addRow, changes.addColumn, changes.removeRow, changes.removeColumn].map(only);
const [moveRow, moveColumn] = [changes.moveRow, changes.moveColumn].map(only);
const sortBy = only(changes.sortBy);
const results = (t: Table) => t.rows.slice(1).map((r, i) => `${r[0]}${[...calculate(t)].find(([at]) => at.startsWith(`${i + 1},`))?.[1].text ?? ""}`);

it("keeps every formula with its cells", () => {
  const same = ["a6", "b2", "c4"];
  expect(results(table)).toEqual(same);
  expect(results(addRow(table, 1))).toEqual(["0", ...same]);
  expect(results(addColumn(table, 1))).toEqual(same);
  expect(results(removeRow(table, 1))).toEqual(["b2", "c4"]);
  expect(results(moveRow(table, 1, 3))).toEqual(["b2", "c4", "a6"]);
  expect(results(moveRow(table, 3, 1))).toEqual(["c4", "a6", "b2"]);
  expect(moveColumn(table, 1, 2).rows[1]).toEqual(["a", "=C2*2", "3"]);
  expect(removeColumn(table, 1).rows[1]).toEqual(["a", "=#gone*2"]);
});

it("gives a new row the formulas of its columns", () => {
  const rows = (t: Table) => t.rows.slice(1).map((r) => r.at(-1));
  expect(rows(addRow(table, 4))).toEqual(["=B2*2", "=B3*2", "=B4*2", "=B5*2"]);
  expect(rows(addRow(table, 2))).toEqual(["=B2*2", "=B3*2", "=B4*2", "=B5*2"]);
  expect(rows(addRow(parseTable("| x | y |\n| - | - |\n| 1 | =x*2 |"), 2))).toEqual(["=x*2", "=x*2"]);
  const added = alone(addRow(table, 4));
  expect([changes.isUntouched(added, 4), changes.isUntouched(added, 3)]).toEqual([true, false]);
  // A total and a formula of only one row are not for the others.
  const total = parseTable("| x | y |\n| - | - |\n| 1 | =A2*2 |\n| 2 | =A3*2 |\n| Total | =sum(y) |");
  expect(rows(addRow(total, 3))).toEqual(["=A2*2", "=A3*2", "=A4*2", "=sum(y)"]);
  expect(rows(addRow(total, 4)).at(-1)).toBe("");
  expect(rows(addRow(parseTable("| x | y |\n| - | - |\n| 1 | 5 |\n| 2 | =A3*2 |"), 3))).toEqual(["5", "=A3*2", ""]);
});

it("sorts by the results", () => {
  expect(results(sortBy(table, 2, false))).toEqual(["b2", "c4", "a6"]);
  expect(results(sortBy(table, 2, true))).toEqual(["a6", "c4", "b2"]);
  const withTotal = { ...table, rows: [...table.rows, ["all", "=sum(x)", ""]] };
  const named = { ...table, rows: [...table.rows, ["**Total**", "", ""]] };
  for (const down of [true, false]) {
    expect(sortBy(withTotal, 1, down).rows[4][0]).toBe("all");
    expect(sortBy(named, 0, down).rows[4][0]).toBe("**Total**");
  }
});

it("keeps the formulas of other tables with its cells", () => {
  const cards = { ...parseTable("| Card | Limit |\n| - | - |\n| a | 5 |\n| b | 7 |\n| Total | =sum(Limit) |"), name: "Cards" };
  const plan = parseTable("| x |\n| - |\n| =Cards!B4 |\n| =sum(Cards!B2:B3) |\n| =B4 |");
  const among = { tables: [cards, plan], at: 0 };
  const formulas = (all: Table[]) => all[1].rows.slice(1).map((r) => r[0]);
  expect(formulas(changes.addRow(among, 1).tables)).toEqual(["=Cards!B5", "=sum(Cards!B3:B4)", "=B4"]);
  expect(formulas(changes.moveColumn(among, 1, 0).tables)).toEqual(["=Cards!A4", "=sum(Cards!A2:A3)", "=B4"]);
  expect(formulas(changes.removeRow(among, 3).tables)).toEqual(["=#gone", "=sum(Cards!B2:B3)", "=B4"]);
  expect(formulas(changes.sortBy(among, 1, true).tables)).toEqual(["=Cards!B4", "=sum(Cards!B3:B2)", "=B4"]);
});
