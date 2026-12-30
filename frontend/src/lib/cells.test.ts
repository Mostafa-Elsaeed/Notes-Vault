import { expect, it } from "vitest";
import { clearCells, copyCells, movedFormulas, putCells, rangeOf, readGrid } from "./cells";
import { alone } from "./tableNames";
import { parseTable } from "./tables";

const table = parseTable("| a | b | c |\n| - | - | - |\n| 1 | 2 | =A2+B |\n| 3 | 4 | =a*2 |");
const column = (at: number) => rangeOf({ row: 2, column: at }, { row: 0, column: at });

it("copies what is shown, and reads it again", () => {
  expect(copyCells(alone(table), column(2))).toMatchObject({ text: "c\n3\n6", formulas: [["c"], ["=A2+B"], ["=a*2"]], whole: { columns: true, rows: false } });
  expect(copyCells(alone(table), rangeOf({ row: 1, column: 0 }, { row: 1, column: 2 }))).toMatchObject({ text: "1\t2\t3", whole: { columns: false, rows: true } });
  expect(readGrid("1\t2\r\n\t4\r\n")).toEqual([["1", "2"], ["", "4"]]);
  expect(readGrid('"two\nlines"\t"say ""hi"""\nx')).toEqual([["two\nlines", 'say "hi"'], ["x"]]);
  expect(readGrid("a\n\nb")).toEqual([["a"], [""], ["b"]]);
});

it("puts cells into a table, which grows", () => {
  const [next] = putCells(alone(table), { row: 2, column: 2 }, [["x", "y"], ["z", ""]]);
  expect(next.rows).toEqual([["a", "b", "c", ""], ["1", "2", "=A2+B", ""], ["3", "4", "x", "y"], ["", "", "z", ""]]);
  expect(next.align).toHaveLength(4);
});

it("moves formulas in the same table", () => {
  const other = alone(parseTable("| x | y | z |\n| - | - | - |\n| 1 | 2 | =A2+B |\n| 3 | 4 | =x*2 |"));
  const copied = copyCells(other, rangeOf({ row: 1, column: 2 }, { row: 2, column: 2 }));
  expect(movedFormulas(other, copied, { row: 2, column: 3 })).toEqual([["=B3+C"], ["=x*2"]]);
});

it("empties cells", () => {
  expect(clearCells(alone(table), column(1))[0].rows).toEqual([["a", "", "c"], ["1", "", "=A2+B"], ["3", "", "=a*2"]]);
});
