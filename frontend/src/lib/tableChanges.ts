// Changes to the rows and columns of a table, with which the cells in formulas go along: "=B2-C2" stays about the same cells. The
// other tables of the note can use them, too, so all tables come back.

import { followCells, isFormula, type Move, moveFormula, type Moves, shownRows, totalRows } from "@/lib/formulas";
import { type Among, withOwn } from "@/lib/tableNames";
import * as tables from "@/lib/tables";
import type { Table } from "@/lib/tables";

const added = (at: number): Move => (n) => (n >= at ? n + 1 : n);
const removed = (at: number): Move => (n) => (n === at ? null : n > at ? n - 1 : n);
const moved = (from: number, to: number): Move => (n) => {
  if (n === from) return to;
  const without = n > from ? n - 1 : n;
  return without >= to ? without + 1 : without;
};

/** All tables of the note after a change, and where its rows or columns are now. Formulas in other notes go along with those: see vault/followCells.ts. */
export interface Changed {
  tables: Table[];
  moves: Moves;
}

function change(among: Among, moves: Moves, work: (table: Table) => Table): Changed {
  const next = { tables: followCells(among, moves), at: among.at };
  const table = next.tables[next.at];
  return { tables: withOwn(next, { ...work(table), name: table.name }), moves };
}

/**
 * The formulas of the columns for a new row, from the closest one. A formula that none of the rows next to that one has is not for the
 * whole column. Below a total, or in an empty table, nothing is copied.
 */
function formulasFor(among: Among, at: number): { from: number; columns: Set<number> } {
  const { rows } = among.tables[among.at];
  const totals = totalRows(among.tables[among.at]);
  const isData = (row: number) => row > 0 && row < rows.length && !totals.has(row);
  const from = isData(at - 1) ? at - 1 : at === 1 && isData(1) ? 1 : 0;
  const near = [from - 1, from + 1].filter(isData);
  const isForAll = (text: string, column: number) =>
    isFormula(text) && (!near.length || near.some((row) => rows[row][column] === moveFormula(among, text, { rows: row - from, columns: 0 })));
  return { from, columns: new Set(from ? rows[from].flatMap((text, column) => (isForAll(text, column) ? [column] : [])) : []) };
}

export function addRow(among: Among, position: number): Changed {
  const at = Math.max(1, position);
  const { from, columns } = formulasFor(among, at);
  const next = change(among, { row: added(at) }, (t) => tables.addRow(t, at));
  if (!columns.size) return next;
  const now = { tables: next.tables, at: among.at };
  const source = from >= at ? from + 1 : from;
  const table = next.tables[among.at];
  const row = table.rows[source].map((text, column) => (columns.has(column) ? moveFormula(now, text, { rows: at - source, columns: 0 }) : ""));
  return { ...next, tables: withOwn(now, { ...table, rows: table.rows.map((r, i) => (i === at ? row : r)) }) };
}
/** Whether nothing was written in a row: it is empty, or has only the formulas that a new row gets. */
export function isUntouched(among: Among, row: number): boolean {
  const cells = among.tables[among.at].rows[row];
  if (cells.every((c) => !c)) return true;
  const fresh = addRow({ tables: removeRow(among, row).tables, at: among.at }, row).tables[among.at].rows[row];
  return cells.every((c, column) => !c || c === fresh[column]);
}

export const addColumn = (among: Among, at: number) => change(among, { column: added(at) }, (t) => tables.addColumn(t, at));
export const removeRow = (among: Among, at: number) => change(among, { row: removed(at) }, (t) => tables.removeRow(t, at));
export const removeColumn = (among: Among, at: number) => change(among, { column: removed(at) }, (t) => tables.removeColumn(t, at));
export const moveRow = (among: Among, from: number, to: number) => change(among, { row: moved(from, to) }, (t) => tables.moveRow(t, from, to));
export const moveColumn = (among: Among, from: number, to: number) => change(among, { column: moved(from, to) }, (t) => tables.moveColumn(t, from, to));

/** By what the cells show, not by their formulas. Totals stay below. */
export function sortBy(among: Among, at: number, down: boolean): Changed {
  const totals = totalRows(among.tables[among.at]);
  const sorted = tables.sortedRows(shownRows(among), at, down);
  const order = [...sorted.filter((n) => !totals.has(n)), ...sorted.filter((n) => totals.has(n))];
  return change(among, { row: (n) => order.indexOf(n) }, (t) => ({ ...t, rows: order.map((n) => t.rows[n]) }));
}
