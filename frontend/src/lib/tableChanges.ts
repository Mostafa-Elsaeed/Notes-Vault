// Changes to the rows and columns of a table, with which the cells in its formulas go along: "=B2-C2" stays about the same cells.

import { followCells, type Move, shownRows, totalRows } from "@/lib/formulas";
import * as tables from "@/lib/tables";
import type { Table } from "@/lib/tables";

const added = (at: number): Move => (n) => (n >= at ? n + 1 : n);
const removed = (at: number): Move => (n) => (n === at ? null : n > at ? n - 1 : n);
const moved = (from: number, to: number): Move => (n) => {
  if (n === from) return to;
  const without = n > from ? n - 1 : n;
  return without >= to ? without + 1 : without;
};

export const addRow = (table: Table, at: number) => tables.addRow(followCells(table, { row: added(Math.max(1, at)) }), at);
export const addColumn = (table: Table, at: number) => tables.addColumn(followCells(table, { column: added(at) }), at);
export const removeRow = (table: Table, at: number) => tables.removeRow(followCells(table, { row: removed(at) }), at);
export const removeColumn = (table: Table, at: number) => tables.removeColumn(followCells(table, { column: removed(at) }), at);
export const moveRow = (table: Table, from: number, to: number) => tables.moveRow(followCells(table, { row: moved(from, to) }), from, to);
export const moveColumn = (table: Table, from: number, to: number) => tables.moveColumn(followCells(table, { column: moved(from, to) }), from, to);

/** By what the cells show, not by their formulas. Totals stay below. */
export function sortBy(table: Table, at: number, down: boolean): Table {
  const totals = totalRows(table);
  const sorted = tables.sortedRows(shownRows(table), at, down);
  const order = [...sorted.filter((n) => !totals.has(n)), ...sorted.filter((n) => totals.has(n))];
  const next = followCells(table, { row: (n) => order.indexOf(n) });
  return { ...next, rows: order.map((n) => next.rows[n]) };
}
