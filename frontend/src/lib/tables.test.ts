import { describe, expect, it } from "vitest";
import { addColumn, addRow, alignColumn, emptyTable, findTables, moveColumn, moveRow, parseTable, removeColumn, removeRow, setCell, sortedRows, tableFromTabs, writeTable } from "./tables";

const source = "| Name | Age |\n| :-- | --: |\n| Omar | 30 |\n| Lina | 4 |";
const find = (text: string) => findTables(text.split("\n")).map((t) => [t.from, t.to]);

describe("finding tables", () => {
  it("needs a head and a line of dashes with as many cells", () => {
    expect(find(`Text\n\n${source}\n\nMore`)).toEqual([[2, 6]]);
    expect(find("a | b\n- | -\n1 | 2")).toEqual([[0, 3]]);
    expect(find("| a |\n| --- |")).toEqual([[0, 2]]);
    for (const text of ["| a | b |\n| --- |", "a\n---", "a | b\nc | d", "> | a |\n> | - |", "- a | b\n--- | ---"]) expect(find(text), text).toEqual([]);
  });
  it("ends at an empty line or another block, and leaves code alone", () => {
    expect(find(`${source}\n# Next`)).toEqual([[0, 4]]);
    expect(find(`${source}\n\n${source}`)).toEqual([[0, 4], [5, 9]]);
    expect(find(`\`\`\`\n${source}\n\`\`\``)).toEqual([]);
    expect(find(`\`\`\`js\nx\n\`\`\`\n${source}`)).toEqual([[3, 7]]);
  });
});

describe("the text of a table", () => {
  it("is read and written", () => {
    expect(parseTable(source)).toEqual({ align: ["left", "right"], rows: [["Name", "Age"], ["Omar", "30"], ["Lina", "4"]] });
    expect(writeTable(parseTable(source))).toBe("| Name | Age |\n| :--- | --: |\n| Omar |  30 |\n| Lina |   4 |");
  });
  it("keeps bars and line breaks in cells", () => {
    const table = parseTable("| a | b |\n| - | - |\n| [[x\\|y]] | 1<br>2 |");
    expect(table.rows[1]).toEqual(["[[x|y]]", "1\n2"]);
    expect(parseTable(writeTable(table))).toEqual(table);
  });
  it("fills up short rows, and leaves out what is too much", () => {
    expect(parseTable("| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |").rows.slice(1)).toEqual([["1", ""], ["1", "2"]]);
  });
  it("changes only the cell that is written in", () => {
    expect(setCell(source, 2, 1, "5 | 6")).toBe(source.replace("| 4 |", "| 5 \\| 6 |"));
    expect(setCell(source, 0, 0, "")).toBe(source.replace("| Name |", "| |"));
    expect(setCell("a | b\n- | -\n1 | 2", 1, 1, "x")).toBe("a | b\n- | -\n1 | x ");
    expect(parseTable(setCell("| a | b |\n| - | - |\n| 1 |", 1, 1, "x")).rows[1]).toEqual(["1", "x"]);
    expect(parseTable(setCell(setCell(source, 1, 0, ""), 1, 0, "new"))).toEqual(parseTable(source.replace("Omar", "new")));
  });
});

describe("rows and columns", () => {
  const table = parseTable(source);
  const names = (t: typeof table) => t.rows.map((r) => r.join());
  it("are added, moved and taken away", () => {
    expect(names(addRow(table, 2))).toEqual(["Name,Age", "Omar,30", ",", "Lina,4"]);
    expect(names(addRow(table, 0))[0]).toBe("Name,Age");
    expect(names(removeRow(table, 1))).toEqual(["Name,Age", "Lina,4"]);
    expect(names(moveRow(table, 2, 1))).toEqual(["Name,Age", "Lina,4", "Omar,30"]);
    expect(names(addColumn(table, 1))[1]).toBe("Omar,,30");
    expect(names(removeColumn(table, 0))[1]).toBe("30");
    expect(moveColumn(table, 0, 1)).toMatchObject({ align: ["right", "left"], rows: [["Age", "Name"], ["30", "Omar"], ["4", "Lina"]] });
    expect(alignColumn(table, 0, "center").align).toEqual(["center", "right"]);
  });
  it("are sorted, numbers by their value and empty cells last", () => {
    expect(sortedRows(table.rows, 1, false)).toEqual([0, 2, 1]);
    expect(sortedRows(addRow(table, 1).rows, 1, true)).toEqual([0, 2, 3, 1]);
    expect(sortedRows([["n"], ["1,918.30"], ["950"], ["x"]], 0, false)).toEqual([0, 2, 1, 3]);
  });
  it("can be empty to start with", () => {
    expect(find(writeTable(emptyTable(3, 2)))).toEqual([[0, 4]]);
  });
});

it("makes a table of cells from a spreadsheet, but not of code", () => {
  expect(tableFromTabs("a\tb\r\n1\t2\r\n")?.rows).toEqual([["a", "b"], ["1", "2"]]);
  for (const text of ["a\tb", "\tif x:\n\treturn", "a\tb\nc", "one\ntwo"]) expect(tableFromTabs(text), text).toBeNull();
});
