import { expect, it } from "vitest";
import { calculate } from "./formulas";
import { addColumn, addRow, moveColumn, moveRow, removeColumn, removeRow, sortBy } from "./tableChanges";
import { parseTable, type Table } from "./tables";

const table = parseTable("| n | x | twice |\n| - | - | - |\n| a | 3 | =B2*2 |\n| b | 1 | =B3*2 |\n| c | 2 | =B4*2 |");
const results = (t: Table) => t.rows.slice(1).map((r, i) => `${r[0]}${[...calculate(t)].find(([at]) => at.startsWith(`${i + 1},`))?.[1].text ?? ""}`);

it("keeps every formula with its cells", () => {
  const same = ["a6", "b2", "c4"];
  expect(results(table)).toEqual(same);
  expect(results(addRow(table, 1))).toEqual(["", ...same]);
  expect(results(addColumn(table, 1))).toEqual(same);
  expect(results(removeRow(table, 1))).toEqual(["b2", "c4"]);
  expect(results(moveRow(table, 1, 3))).toEqual(["b2", "c4", "a6"]);
  expect(results(moveRow(table, 3, 1))).toEqual(["c4", "a6", "b2"]);
  expect(moveColumn(table, 1, 2).rows[1]).toEqual(["a", "=C2*2", "3"]);
  expect(removeColumn(table, 1).rows[1]).toEqual(["a", "=#gone*2"]);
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
