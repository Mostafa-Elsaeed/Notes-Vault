// Changes to the rows and columns of a table, with which the cells in formulas go along: "=B2-C2" stays about the same cells. The
// other tables of the note can use them, too, so all tables come back.

import { followCells, type Move, shownRows, totalRows } from "@/lib/formulas";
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

function change(among: Among, moves: { row?: Move; column?: Move }, work: (table: Table) => Table): Table[] {
  const next = { tables: followCells(among, moves), at: among.at };
  return withOwn(next, work(next.tables[next.at]));
}

export const addRow = (among: Among, at: number) => change(among, { row: added(Math.max(1, at)) }, (t) => tables.addRow(t, at));
export const addColumn = (among: Among, at: number) => change(among, { column: added(at) }, (t) => tables.addColumn(t, at));
export const removeRow = (among: Among, at: number) => change(among, { row: removed(at) }, (t) => tables.removeRow(t, at));
export const removeColumn = (among: Among, at: number) => change(among, { column: removed(at) }, (t) => tables.removeColumn(t, at));
export const moveRow = (among: Among, from: number, to: number) => change(among, { row: moved(from, to) }, (t) => tables.moveRow(t, from, to));
export const moveColumn = (among: Among, from: number, to: number) => change(among, { column: moved(from, to) }, (t) => tables.moveColumn(t, from, to));

/** By what the cells show, not by their formulas. Totals stay below. */
export function sortBy(among: Among, at: number, down: boolean): Table[] {
  const totals = totalRows(among.tables[among.at]);
  const sorted = tables.sortedRows(shownRows(among), at, down);
  const order = [...sorted.filter((n) => !totals.has(n)), ...sorted.filter((n) => totals.has(n))];
  return change(among, { row: (n) => order.indexOf(n) }, (t) => ({ ...t, rows: order.map((n) => t.rows[n]) }));
}
