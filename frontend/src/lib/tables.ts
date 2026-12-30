// Tables in Markdown: finding them, and changing their cells, rows and columns.

import { readNumber } from "@/lib/formulas";
import { readTableName } from "@/lib/tableNames";

export type Align = "left" | "center" | "right" | null;

export interface Table {
  /** The first row is the head. All rows have the same number of cells, as the text they show: "|" and line breaks are themselves. */
  rows: string[][];
  align: Align[];
  /** From the line above it. */
  name?: string;
}

export interface TableLines {
  /** The first line, and the one after the last, counted from 0. */
  from: number;
  to: number;
  /** From the line above it, which is not one of these. */
  name?: string;
}

const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** What ends a table without an empty line. */
const OTHER_BLOCK = /^(?: {4}|\t| {0,3}(?:#{1,6}(?:\s|$)|>|```|~~~|[-*+]\s|\d+[.)]\s))/;
const FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})/;

interface CellPlace {
  from: number;
  to: number;
}

/** Where the cells of a line are, between the bars. A bar after a backslash is a part of the text. */
function cellPlaces(line: string): CellPlace[] {
  const bars = [...line.matchAll(/\\.|\|/g)].filter((m) => m[0] === "|").map((m) => m.index);
  const end = line.trimEnd().length;
  const start = line.length - line.trimStart().length;
  const edges = [...(line[start] === "|" ? [] : [start - 1]), ...bars, ...(bars.at(-1) === end - 1 && end - 1 > start ? [] : [end])];
  return edges.slice(1).map((to, i) => ({ from: edges[i] + 1, to }));
}

const shown = (cell: string) => cell.trim().replace(/\\\|/g, "|").replace(/<br\s*\/?>/gi, "\n");
const written = (text: string) =>
  text
    .trim()
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, "<br>");

const cellsOf = (line: string) => cellPlaces(line).map(({ from, to }) => shown(line.slice(from, to)));

/** The tables of a note. Those in quotes and lists stay text. */
export function findTables(lines: Iterable<string>): TableLines[] {
  const tables: TableLines[] = [];
  let fence: string | null = null;
  let before = "";
  let above = "";
  let open: TableLines | null = null;
  let n = 0;
  for (const line of lines) {
    if (open && line.trim() && !OTHER_BLOCK.test(line)) open.to = n + 1;
    else {
      open = null;
      const mark = FENCE.exec(line)?.[1];
      if (fence) {
        if (mark?.startsWith(fence) && !line.trim().slice(mark.length).trim()) fence = null;
      } else if (mark) fence = mark;
      else if (line.includes("|") && DELIMITER.test(line) && before.includes("|") && !OTHER_BLOCK.test(before) && cellPlaces(before).length === cellPlaces(line).length) {
        tables.push((open = { from: n - 1, to: n + 1, name: readTableName(above) }));
      }
    }
    above = before;
    before = line;
    n++;
  }
  return tables;
}

const alignOf = (cell: string): Align => {
  const [left, right] = [cell.startsWith(":"), cell.endsWith(":")];
  return left && right ? "center" : right ? "right" : left ? "left" : null;
};

export function parseTable(source: string): Table {
  const [head, delimiter, ...body] = source.split("\n");
  const align = cellsOf(delimiter).map(alignOf);
  const row = (line: string) => {
    const cells = cellsOf(line);
    return align.map((_, i) => cells[i] ?? "");
  };
  return { rows: [head, ...body].map(row), align };
}

/** All tables of a note, with their names. */
export function readTables(text: string): Table[] {
  const lines = text.split(/\r?\n/);
  return findTables(lines).map(({ from, to, name }) => ({ ...parseTable(lines.slice(from, to).join("\n")), name }));
}

/** Changes what is written in the cells of all tables of a note. Everything else stays as it is, also the spaces in the tables. */
export function changeCells(text: string, change: (cell: string) => string): string {
  const lines = text.split("\n");
  for (const { from, to } of findTables(lines.map((line) => line.replace(/\r$/, ""))))
    for (let n = from; n < to; n++) {
      if (n === from + 1) continue;
      lines[n] = cellPlaces(lines[n]).reduceRight((line, { from: start, to: end }) => line.slice(0, start) + change(line.slice(start, end)) + line.slice(end), lines[n]);
    }
  return lines.join("\n");
}

/** As text, with the columns under each other. */
export function writeTable({ rows, align }: Table): string {
  const cells = rows.map((r) => r.map(written));
  const wide = align.map((_, c) => Math.min(40, Math.max(3, ...cells.map((r) => r[c].length))));
  const line = (r: string[]) => `| ${r.map((cell, c) => (align[c] === "right" ? cell.padStart(wide[c]) : cell.padEnd(wide[c]))).join(" | ")} |`;
  const marks = align.map((a, c) => (a === "left" || a === "center" ? ":" : "-") + "-".repeat(wide[c] - 2) + (a === "right" || a === "center" ? ":" : "-"));
  return [line(cells[0]), line(marks), ...cells.slice(1).map(line)].join("\n");
}

/** Changes one cell and leaves the rest as it was written. */
export function setCell(source: string, row: number, column: number, text: string): string {
  const lines = source.split("\n");
  const at = row ? row + 1 : 0;
  const place = cellPlaces(lines[at])[column];
  if (!place) {
    const table = parseTable(source);
    table.rows[row][column] = text;
    return writeTable(table);
  }
  const cell = written(text);
  lines[at] = `${lines[at].slice(0, place.from)} ${cell}${cell && " "}${lines[at].slice(place.to)}`;
  return lines.join("\n");
}

const without = <T>(list: T[], at: number) => list.filter((_, i) => i !== at);
const withOne = <T>(list: T[], at: number, item: T) => [...list.slice(0, at), item, ...list.slice(at)];
const moved = <T>(list: T[], from: number, to: number) => withOne(without(list, from), to, list[from]);

export const addRow = ({ rows, align }: Table, at: number): Table => ({ align, rows: withOne(rows, Math.max(1, at), align.map(() => "")) });
export const addColumn = ({ rows, align }: Table, at: number): Table => ({ align: withOne(align, at, null), rows: rows.map((r) => withOne(r, at, "")) });
export const removeRow = ({ rows, align }: Table, at: number): Table => ({ align, rows: without(rows, at) });
export const removeColumn = ({ rows, align }: Table, at: number): Table => ({ align: without(align, at), rows: rows.map((r) => without(r, at)) });
export const moveRow = ({ rows, align }: Table, from: number, to: number): Table => ({ align, rows: moved(rows, from, to) });
export const moveColumn = ({ rows, align }: Table, from: number, to: number): Table => ({ align: moved(align, from, to), rows: rows.map((r) => moved(r, from, to)) });
export const alignColumn = ({ rows, align }: Table, at: number, to: Align): Table => ({ rows, align: align.map((a, i) => (i === at ? to : a)) });
/** The rows in their new order, by their numbers. The head stays where it is, and empty cells come last. */
export function sortedRows(rows: string[][], at: number, down: boolean): number[] {
  const compare = (a: string, b: string) => {
    const [x, y] = [readNumber(a), readNumber(b)];
    return x && y ? x.n - y.n : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  };
  const order = (a: string, b: string) => Number(!a) - Number(!b) || compare(a, b) * (down ? -1 : 1);
  const body = rows.map((_, i) => i).slice(1);
  return [0, ...body.sort((a, b) => order(rows[a][at], rows[b][at]))];
}

export const emptyTable = (rows: number, columns: number): Table => ({ align: Array<Align>(columns).fill(null), rows: Array.from({ length: rows }, () => Array<string>(columns).fill("")) });

/** Cells copied from a spreadsheet come as lines with tabs. Null when the text is something else. */
export function tableFromTabs(text: string): Table | null {
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
  const columns = rows[0].length;
  // An indent is a tab too: the first cell must not always be empty.
  if (rows.length < 2 || columns < 2 || rows.some((r) => r.length !== columns) || rows.every((r) => !r[0].trim())) return null;
  return { align: Array<Align>(columns).fill(null), rows: rows.map((r) => r.map((c) => c.trim())) };
}
