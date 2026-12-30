// Some cells of a table at once: which ones, their text for the clipboard, and putting others in their place.

import { moveFormula, shownRows } from "@/lib/formulas";
import { type Among, withOwn } from "@/lib/tableNames";
import * as tables from "@/lib/tables";
import type { Table } from "@/lib/tables";

export interface Cell {
  row: number;
  column: number;
}
/** From the first to the last one, both included. */
export interface Range {
  from: Cell;
  to: Cell;
}
type Grid = string[][];

export const rangeOf = (a: Cell, b: Cell): Range => ({
  from: { row: Math.min(a.row, b.row), column: Math.min(a.column, b.column) },
  to: { row: Math.max(a.row, b.row), column: Math.max(a.column, b.column) },
});
export const isIn = ({ from, to }: Range, { row, column }: Cell) => row >= from.row && row <= to.row && column >= from.column && column <= to.column;
export const isWhole = ({ from, to }: Range, { rows, align }: Table) => ({
  columns: from.row === 0 && to.row === rows.length - 1,
  rows: from.column === 0 && to.column === align.length - 1,
});
const cut = (rows: Grid, { from, to }: Range): Grid => rows.slice(from.row, to.row + 1).map((r) => r.slice(from.column, to.column + 1));

/** As spreadsheets write it: lines with tabs, and quotes around a cell that has either of them. */
const written = (cell: string) => (/[\t\n"]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
const writeGrid = (grid: Grid) => grid.map((r) => r.map(written).join("\t")).join("\n");
export function readGrid(text: string): Grid {
  const rows: Grid = [[]];
  for (const m of text.replace(/\r\n?/g, "\n").replace(/\n$/, "").matchAll(/(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/g)) {
    rows.at(-1)!.push((m[1]?.replaceAll('""', '"') ?? m[2]).trim());
    if (!m[3]) break;
    if (m[3] === "\n") rows.push([]);
  }
  return rows;
}

/** What was copied in Quanta. Other apps, and other tables, get what the cells show; in the same table the formulas go along. */
export interface Copied {
  text: string;
  shown: Grid;
  formulas: Grid;
  from: Cell;
  whole: { rows: boolean; columns: boolean };
}
export function copyCells(among: Among, range: Range): Copied {
  const table = among.tables[among.at];
  const shown = cut(shownRows(among), range);
  return { text: writeGrid(shown), shown, formulas: cut(table.rows, range), from: range.from, whole: isWhole(range, table) };
}

/** Puts cells into a table, from one of them on. It grows when they need more room. */
export function putCells(among: Among, at: Cell, grid: Grid): Table[] {
  let table = among.tables[among.at];
  const wide = Math.max(...grid.map((r) => r.length));
  while (table.rows.length < at.row + grid.length) table = tables.addRow(table, table.rows.length);
  while (table.align.length < at.column + wide) table = tables.addColumn(table, table.align.length);
  return withOwn(among, { ...table, rows: table.rows.map((r, row) => r.map((text, column) => grid[row - at.row]?.[column - at.column] ?? text)) });
}

/** What was copied from the same table, for its new place: "=B2" one row further down is "=B3". */
export const movedFormulas = (among: Among, { formulas, from }: Copied, at: Cell): Grid =>
  formulas.map((r) => r.map((text) => moveFormula(among, text, { rows: at.row - from.row, columns: at.column - from.column })));

export const clearCells = (among: Among, range: Range): Table[] =>
  withOwn(among, { ...among.tables[among.at], rows: among.tables[among.at].rows.map((r, row) => r.map((text, column) => (isIn(range, { row, column }) ? "" : text))) });
