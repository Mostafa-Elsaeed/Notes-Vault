// Tables in the editor. Each is shown as a real table, whose cells are written in directly; the note keeps the Markdown.
// With the cursor inside its text, such as after a search, the text itself is shown.

import { invertedEffects, redo, undo } from "@codemirror/commands";
import { EditorState, type Extension, Prec, StateEffect, StateField, type Text, Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, WidgetType } from "@codemirror/view";
import { dragCard } from "@/lib/cardDrag";
import { isOn } from "@/lib/features";
import { calculateAll, cellName, columnLetter, columnWord, fillColumn, followName, followTables, isFormula, type Result, writingAt } from "@/lib/formulas";
import * as changes from "@/lib/tableChanges";
import { type Among, type Around, cleanName, isFreeName, tableNameLine, tableTitle, tableWord, withOwn } from "@/lib/tableNames";
import * as tables from "@/lib/tables";
import type { Table } from "@/lib/tables";
import { type CellsMoved, takenBack } from "@/lib/vault/followCells";
import { type Axis, CellSelection, copiedLine } from "./cellSelection";
import { formulaHelp, isInTotal } from "./formulaHelp";

export interface TableMenuItem {
  title?: string;
  separator?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

export interface TableOptions {
  /** The text of a cell as HTML that is safe to show. */
  render: (markdown: string) => string;
  openLink: (linktext: string, newLeaf: boolean) => void;
  notice?: (message: string) => void;
  /** The note and the others, for formulas. */
  around?: () => Around;
  /** Rows or columns have another place, also by undoing: formulas in other notes can be about them. */
  onMoved?: (moved: CellsMoved) => void;
  showMenu: (at: { clientX: number; clientY: number }, items: TableMenuItem[], title: string) => void;
}

/** Something changed in other notes, which formulas may use. */
export const othersChanged = StateEffect.define<null>();
const cellsMoved = StateEffect.define<CellsMoved>();

interface Place {
  /** Where the line with its name begins; the same as `from` when it has none. */
  start: number;
  from: number;
  to: number;
}
interface Found {
  places: Place[];
  sources: string[];
  tables: Table[];
  results: Map<string, Result>[];
  shown: DecorationSet;
}
/** A table of the note as it is now. */
interface Here extends Among {
  place: Place;
  table: Table;
}

/** A cell: its row and column, and whether the cursor goes to its start. */
interface Target {
  row: number;
  column: number;
  atStart?: boolean;
}

const cellIn = (dom: Element, { row, column }: Target) => dom.querySelector<HTMLElement>(`[data-cell="${row},${column}"]`);
const readCell = (cell: HTMLElement) => cell.innerText.replace(/\n$/, "");
let madeTables = 0;
/** What the formulas of each shown table give now: the editor cannot be asked while it is changing. */
const latest = new WeakMap<HTMLElement, Map<string, Result>>();
/** Puts a cell into the formula that is being written in some table of an editor. */
const takers = new WeakMap<EditorView, (table: number, target: Target) => boolean>();

/** The result of a formula, or the text with its links and bold words. */
function showCell(cell: HTMLElement, text: string, result: Result | undefined, options: TableOptions) {
  cell.title = result ? text : "";
  delete cell.dataset.raw;
  cell.dataset.result = result?.text ?? "";
  if (!result) return void (cell.innerHTML = options.render(text));
  const span = document.createElement("span");
  span.className = result.isError ? "cell-mistake" : "cell-result";
  span.textContent = result.text;
  cell.replaceChildren(span);
}

function putCursor(cell: HTMLElement, atStart = false) {
  cell.focus();
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(atStart);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  cell.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** A table that is alone needs no name, unless it was given one. */
const titleOf = (all: Table[], at: number) => (all[at].name || (isOn("formulas") && all.length > 1) ? tableTitle(all, at) : "");
/** The name above a table. While a new one is written there, it stays. */
function showTitle(dom: HTMLElement, title: string) {
  const line = dom.querySelector<HTMLElement>(".cm-table-name");
  if (line?.querySelector("input")) return;
  if (!title) return line?.remove();
  if (line?.textContent === title) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = "name";
  button.textContent = title;
  button.dir = "auto";
  button.title = "Name this table";
  const next = document.createElement("div");
  next.className = "cm-table-name";
  next.append(button);
  line?.remove();
  dom.prepend(next);
}

class TableWidget extends WidgetType {
  /** The same text can show other results, when they come from another table. */
  private readonly shownResults: string;
  constructor(
    readonly source: string,
    readonly table: Table,
    readonly results: Map<string, Result>,
    /** Its name, or "" when it needs none. */
    readonly title: string,
    readonly options: TableOptions,
  ) {
    super();
    this.shownResults = JSON.stringify([...results]);
  }
  eq(other: TableWidget) {
    return other.source === this.source && other.title === this.title && other.shownResults === this.shownResults;
  }
  get estimatedHeight() {
    return this.table.rows.length * 36 + (this.title ? 62 : 40);
  }
  /** Events in it are its own, and not the editor's. */
  ignoreEvent() {
    return true;
  }

  toDOM(view: EditorView) {
    const dom = document.createElement("div");
    dom.className = "cm-table";
    this.fill(dom, view);
    listen(dom, view, this.options);
    return dom;
  }

  /** The same table with another text: the cell that is written in must stay. */
  updateDOM(dom: HTMLElement, view: EditorView) {
    if (!dom.classList.contains("cm-table")) return false;
    const { rows, align } = this.table;
    const { results } = this;
    latest.set(dom, results);
    showTitle(dom, this.title);
    if (dom.dataset.size !== `${rows.length},${align.length}`) this.fill(dom, view);
    else rows.forEach((r, row) => r.forEach((text, column) => this.fillCell(cellIn(dom, { row, column })!, text, column, results.get(`${row},${column}`))));
    return true;
  }

  private fill(dom: HTMLElement, view: EditorView) {
    const { rows, align } = this.table;
    dom.dataset.size = `${rows.length},${align.length}`;
    const { results } = this;
    latest.set(dom, results);
    const table = document.createElement("table");
    dom.classList.toggle("has-names", !view.state.readOnly);
    rows.forEach((r, row) => {
      const line = table.insertRow();
      r.forEach((text, column) => {
        const cell = document.createElement(row ? "td" : "th");
        cell.dataset.cell = `${row},${column}`;
        cell.dir = "auto";
        cell.tabIndex = 0;
        if (!view.state.readOnly) cell.contentEditable = "plaintext-only";
        cell.setAttribute("aria-label", `${cellName(row, column)}${row ? "" : ", head"}`);
        if (!row) cell.dataset.letter = columnLetter(column);
        if (!column) cell.dataset.number = String(row + 1);
        cell.dataset.drop = cell.dataset.cell;
        this.fillCell(cell, text, column, results.get(`${row},${column}`));
        line.append(cell);
      });
    });
    const scroll = document.createElement("div");
    scroll.className = "cm-table-scroll";
    scroll.tabIndex = -1;
    scroll.append(table);
    const button = (name: string, sign: string, action: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = sign;
      b.title = name;
      b.setAttribute("aria-label", name);
      b.dataset.action = action;
      return b;
    };
    dom.replaceChildren(scroll, ...(view.state.readOnly ? [] : [button("Table options", "⋮", "menu"), button("Add a column", "+", "column"), button("Add a row", "+", "row")]));
    showTitle(dom, this.title);
  }

  private fillCell(cell: HTMLElement, text: string, column: number, result?: Result) {
    cell.style.textAlign = this.table.align[column] ?? "";
    if (cell === document.activeElement) {
      if (readCell(cell).trim() !== text) {
        cell.textContent = text;
        putCursor(cell);
      }
    } else if (cell.dataset.text !== text || cell.dataset.raw || (cell.dataset.result ?? "") !== (result?.text ?? "") || !!cell.title !== !!result) showCell(cell, text, result, this.options);
    cell.dataset.text = text;
  }
}

function find(state: EditorState, options: TableOptions, before?: Found, isNew = false): Found {
  const { doc, selection } = state;
  const places = placesIn(doc);
  const sources = places.map(({ start, to }) => doc.sliceString(start, to));
  // Most changes are not in a table, and then everything in them is as it was.
  const isSame = !!before && sources.length === before.sources.length && sources.every((source, i) => source === before.sources[i]);
  const all = isSame ? before.tables : tablesAt(doc, places);
  const results = isSame && !isNew ? before.results : isOn("formulas") ? calculateAll(all, options.around?.()) : all.map(() => new Map<string, Result>());
  const shown = places.flatMap(({ start, to }, i) => {
    const inside = (at: number) => at > start && at < to;
    if (selection.ranges.some((r) => inside(r.from) || inside(r.to))) return [];
    return [Decoration.replace({ widget: new TableWidget(sources[i], all[i], results[i], titleOf(all, i), options), block: true }).range(start, to)];
  });
  return { places, sources, tables: all, results, shown: Decoration.set(shown) };
}
type NamedPlace = Place & { name?: string };
function placesIn(doc: Text): NamedPlace[] {
  return tables.findTables(doc.iterLines()).map((lines) => {
    const from = doc.line(lines.from + 1).from;
    return { start: lines.name ? doc.line(lines.from).from : from, from, to: doc.line(lines.to).to, name: lines.name };
  });
}
const tablesAt = (doc: Text, places: NamedPlace[]): Table[] => places.map(({ from, to, name }) => ({ ...tables.parseTable(doc.sliceString(from, to)), name }));

/** Set when the extension is on, for the commands below. */
const fields = new WeakMap<EditorView, StateField<Found>>();
const foundIn = (view: EditorView) => fields.get(view) && view.state.field(fields.get(view)!, false);

const placeOf = (view: EditorView, dom: HTMLElement) => {
  const at = view.posAtDOM(dom);
  return foundIn(view)?.places.find((p) => p.start <= at && at <= p.to);
};
const domOf = (view: EditorView, place: Place) => [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-table")].find((d) => placeOf(view, d)?.from === place.from);

function goTo(view: EditorView, place: Place, target: Target) {
  const dom = domOf(view, place);
  const cell = dom && cellIn(dom, target);
  if (cell) putCursor(cell, target.atStart);
  return !!cell;
}

const isSameTable = (a: Table, b: Table) => a === b || tables.writeTable(a) === tables.writeTable(b);

/** Writes the tables anew that are different now, and goes to a cell of this one. */
function rewrite(view: EditorView, { at, tables: before }: Among, next: Table[] | changes.Changed, target?: Target) {
  const { tables: after, moves } = Array.isArray(next) ? { tables: next, moves: null } : next;
  const places = foundIn(view)?.places;
  if (!places) return;
  const changed = after.flatMap((table, i) => (isSameTable(table, before[i]) ? [] : [{ from: places[i].from, to: places[i].to, insert: tables.writeTable(table) }]));
  if (changed.length) view.dispatch({ changes: changed, effects: moves ? cellsMoved.of({ tables: before, at, moves }) : [], userEvent: "input.table" });
  if (target) goTo(view, foundIn(view)!.places[at], target);
}

function deleteTable(view: EditorView, { start, to }: Place) {
  // The line it was on goes, too.
  view.dispatch({ changes: { from: start, to: Math.min(view.state.doc.length, to + 1) }, selection: { anchor: start }, userEvent: "delete.table" });
  view.focus();
}

/** Writes the line above a table, or takes it away for an empty name. */
function nameTable(view: EditorView, { start, from }: Place, name: string) {
  view.dispatch({ changes: { from: start, to: from, insert: name && `${tableNameLine(name)}\n` }, userEvent: "input.table" });
}

/** Puts the cursor of the note above or below a table. There is always a line for it. */
function leave(view: EditorView, place: Place, below: boolean) {
  const { doc } = view.state;
  const line = below ? doc.lineAt(place.to) : doc.lineAt(place.start);
  if (below && line.number === doc.lines) view.dispatch({ changes: { from: place.to, insert: "\n" }, selection: { anchor: place.to + 1 }, userEvent: "input" });
  else if (!below && line.number === 1) view.dispatch({ changes: { from: 0, insert: "\n" }, selection: { anchor: 0 }, userEvent: "input" });
  else view.dispatch({ selection: { anchor: below ? line.to + 1 : line.from - 1 }, scrollIntoView: true });
  view.focus();
}

/** What can be done with a table from one of its cells. */
function menusFor(view: EditorView, here: Here, { row, column }: Target, on: { startFormula?: () => void; rename?: () => void } = {}) {
  const { rows, align } = here.table;
  const to = (next: Table[] | changes.Changed, target: Target) => () => rewrite(view, here, next, target);
  const alignment = (["left", "center", "right"] as const).filter((a) => (align[column] ?? "left") !== a);
  const text = rows[row][column];
  const canCalculate = !!row && isOn("formulas");
  const formula: TableMenuItem[] = [
    ...(canCalculate && !text ? [{ title: "Write a formula", onClick: on.startFormula }] : []),
    ...(canCalculate && isFormula(text) && rows.length > 2 ? [{ title: "Use this formula in the whole column", onClick: to(withOwn(here, fillColumn(here, row, column)), { row, column }) }] : []),
  ];
  const ofRow: TableMenuItem[] = [
    ...(row ? [{ title: "Add row above", onClick: to(changes.addRow(here, row), { row, column }) }] : []),
    { title: "Add row below", onClick: to(changes.addRow(here, row + 1), { row: row + 1, column }) },
    ...(row > 1 ? [{ title: "Move row up", onClick: to(changes.moveRow(here, row, row - 1), { row: row - 1, column }) }] : []),
    ...(row && row < rows.length - 1 ? [{ title: "Move row down", onClick: to(changes.moveRow(here, row, row + 1), { row: row + 1, column }) }] : []),
    ...(row ? [{ title: "Delete row", danger: true, onClick: to(changes.removeRow(here, row), { row: Math.min(row, rows.length - 2), column }) }] : []),
  ];
  const ofColumn: TableMenuItem[] = [
    { title: "Add column before", onClick: to(changes.addColumn(here, column), { row, column }) },
    { title: "Add column after", onClick: to(changes.addColumn(here, column + 1), { row, column: column + 1 }) },
    ...(column ? [{ title: "Move column back", onClick: to(changes.moveColumn(here, column, column - 1), { row, column: column - 1 }) }] : []),
    ...(column < align.length - 1 ? [{ title: "Move column on", onClick: to(changes.moveColumn(here, column, column + 1), { row, column: column + 1 }) }] : []),
    { title: "Sort A to Z", onClick: to(changes.sortBy(here, column, false), { row: 0, column }) },
    { title: "Sort Z to A", onClick: to(changes.sortBy(here, column, true), { row: 0, column }) },
    ...alignment.map((a) => ({ title: `Align ${a}`, onClick: to(withOwn(here, tables.alignColumn(here.table, column, a)), { row, column }) })),
    ...(align.length > 1 ? [{ title: "Delete column", danger: true, onClick: to(changes.removeColumn(here, column), { row, column: Math.max(0, column - 1) }) }] : []),
  ];
  const all: TableMenuItem[] = [
    ...(formula.length ? [...formula, { separator: true }] : []),
    ...ofRow,
    { separator: true },
    ...ofColumn,
    { separator: true },
    ...(on.rename ? [{ title: here.table.name ? "Rename table" : "Name this table", onClick: on.rename }] : []),
    { title: "Edit as text", onClick: () => (view.dispatch({ selection: { anchor: here.place.from + 1 } }), view.focus()) },
    { title: "Delete table", danger: true, onClick: () => deleteTable(view, here.place) },
  ];
  return { row: ofRow, column: ofColumn, all };
}

/** Whether the cursor is on the first or last line of a cell, which can have several. */
function atEdge(cell: HTMLElement, down: boolean) {
  const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null;
  const at = range?.getClientRects()[0];
  if (!at) return true;
  const all = document.createRange();
  all.selectNodeContents(cell);
  const box = all.getBoundingClientRect();
  return down ? box.bottom - at.bottom < at.height / 2 : at.top - box.top < at.height / 2;
}

function textBeside(cell: HTMLElement, after: boolean) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return "x";
  const range = selection.getRangeAt(0).cloneRange();
  if (after) range.setEnd(cell, cell.childNodes.length);
  else range.setStart(cell, 0);
  return range.toString();
}

function listen(dom: HTMLElement, view: EditorView, options: TableOptions) {
  const cellOf = (e: Event) => (e.target as Element).closest?.<HTMLElement>("[data-cell]") ?? null;
  const targetOf = (cell: HTMLElement): Target => {
    const [row, column] = cell.dataset.cell!.split(",").map(Number);
    return { row, column };
  };
  /** The one that was used last: buttons take the focus away. */
  let last: Target = { row: 0, column: 0 };
  const now = (): Here | undefined => {
    const found = dom.isConnected ? foundIn(view) : null;
    const place = found && placeOf(view, dom);
    if (!place) return undefined;
    const at = found.places.indexOf(place);
    return { ...options.around?.(), place, at, tables: found.tables, table: found.tables[at] };
  };
  const openMenu = (at: { clientX: number; clientY: number }, target: Target) => {
    const here = now();
    if (here && !view.state.readOnly) options.showMenu(at, menusFor(view, here, target, { startFormula: () => startFormula(target), rename }).all, isOn("formulas") ? `Cell ${cellName(target.row, target.column)}` : "Table");
  };

  const active = () => (dom.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>("[data-cell]") : null);

  // ----- several cells at once -----
  const selection = new CellSelection({
    dom,
    now,
    write: (among, next) => rewrite(view, among, next),
    cellOf: (target) => {
      const cell = target?.closest<HTMLElement>("[data-cell]");
      return cell && dom.contains(cell) && !view.state.readOnly ? targetOf(cell) : null;
    },
    active: () => {
      const cell = active();
      return cell && targetOf(cell);
    },
    history: (step) => void (step === "undo" ? undo : redo)(view),
    goTo: (target, all) => {
      const cell = cellIn(dom, target);
      if (!cell) return;
      putCursor(cell);
      if (all) window.getSelection()?.selectAllChildren(cell);
    },
  });

  // ----- the letters and numbers at the edges -----
  // They are drawn by the cells beside them (see globals.css), which so stay nothing but text.
  const edgeAt = (e: MouseEvent): { axis: Axis; cell: HTMLElement; target: Target } | null => {
    const cell = dom.classList.contains("has-names") && cellOf(e);
    if (!cell) return null;
    const box = cell.getBoundingClientRect();
    const axis = cell.dataset.letter && e.clientY < box.top ? "column" : cell.dataset.number && e.clientX < box.left ? "row" : null;
    return axis && { axis, cell, target: targetOf(cell) };
  };
  const openEdge = (at: { clientX: number; clientY: number }, axis: Axis, target: Target) => {
    const here = now();
    if (!here) return;
    const name = axis === "row" ? `Row ${target.row + 1}` : `Column ${columnLetter(target.column)}`;
    selection.selectLine(axis, target);
    const isRow = axis === "row";
    const first = isRow ? { row: target.row, column: 0 } : { row: 0, column: target.column };
    /** Next to this one, so that nothing is written over. */
    const pasteNew = () => {
      const now0 = now();
      if (!now0) return;
      rewrite(view, now0, isRow ? changes.addRow(now0, target.row + 1) : changes.addColumn(now0, target.column + 1));
      run(selection.pasteAt(isRow ? { row: target.row + 1, column: 0 } : { row: 0, column: target.column + 1 }));
    };
    const clipboard: TableMenuItem[] = [
      { title: "Copy", onClick: () => run(selection.copy()) },
      { title: "Cut", onClick: () => run(selection.cutOut()) },
      { title: "Paste here", onClick: () => run(selection.pasteAt(first)) },
      ...(copiedLine(axis) ? [{ title: isRow ? "Paste as a new row" : "Paste as a new column", onClick: pasteNew }] : []),
      { separator: true },
    ];
    options.showMenu(at, [...clipboard, ...menusFor(view, here, target)[axis]], name);
  };
  const run = (work: Promise<void>) => void work.catch((error: Error) => options.notice?.(error.message));
  /** Tables have places of their own: a row does not go into another table. */
  const kind = `table-${++madeTables}`;
  const markLine = (axis: Axis, from: number, to: number | null) => {
    for (const cell of dom.querySelectorAll<HTMLElement>("[data-cell]")) {
      const at = targetOf(cell)[axis];
      cell.toggleAttribute("data-moving", to !== null && at === from);
      if (to !== null && at === to && to !== from) cell.dataset.put = `${axis}-${to < from ? "before" : "after"}`;
      else delete cell.dataset.put;
    }
  };
  let endDrag = () => {};
  dom.addEventListener("pointerdown", (e) => {
    const edge = edgeAt(e);
    if (!edge || !e.isPrimary) return;
    const { axis, cell, target } = edge;
    // The head stays the first row.
    if (axis === "row" && !target.row) return;
    for (const c of dom.querySelectorAll<HTMLElement>("[data-cell]")) c.dataset.kind = kind;
    const placeIn = (dropped: string) => {
      const [row, column] = dropped.split(",").map(Number);
      return axis === "row" ? Math.max(1, row) : column;
    };
    const from = target[axis];
    endDrag();
    endDrag = dragCard(
      e,
      cell,
      axis,
      (_, dropped, at) => {
        const to = placeIn(dropped);
        const here = now();
        // Held and let go again, without a move. The browser still sends a mouse press for it, which would close the menu.
        if (to === from) return void (at.touch && setTimeout(openEdge, 60, { clientX: at.x, clientY: at.y }, axis, target));
        if (here) rewrite(view, here, (axis === "row" ? changes.moveRow : changes.moveColumn)(here, from, to));
      },
      { kind, onOver: (dropped) => markLine(axis, from, dropped === null ? null : placeIn(dropped)) },
    );
  });

  // ----- formulas -----
  const beforeCursor = (cell: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed || !cell.contains(selection.anchorNode)) return null;
    const range = selection.getRangeAt(0).cloneRange();
    range.setStart(cell, 0);
    return range.toString();
  };
  /** Writes into the cell with the cursor, in place of the word before it. */
  const put = (word: string, text: string) => {
    const cell = active();
    const before = cell && beforeCursor(cell);
    const here = now();
    if (!cell || before === null || !here) return;
    const kept = before.slice(0, before.length - word.length) + text;
    cell.textContent = kept + readCell(cell).slice(before.length);
    window.getSelection()?.collapse(cell.firstChild, kept.length);
    save(cell, here.place);
    suggest(cell);
  };
  const help = formulaHelp(dom, put);
  function suggest(cell: HTMLElement) {
    const { row, column } = targetOf(cell);
    const before = row && isOn("formulas") ? beforeCursor(cell) : null;
    const here = before === null ? null : now();
    if (here) help.update(cell, here, row, column, before!);
    else help.close();
  }
  function startFormula(target: Target) {
    const cell = cellIn(dom, target);
    if (!cell) return;
    putCursor(cell);
    put("", "=");
  }
  /** As in other spreadsheets: where a value is missing in a formula, a press on another cell puts that one in, also of another table. */
  const takeCell = (table: number, { row, column }: Target) => {
    const cell = active();
    const here = now();
    if (!cell || !here || !isOn("formulas") || !targetOf(cell).row) return false;
    const own = targetOf(cell);
    const isOwn = table === here.at;
    if (isOwn && row === own.row && column === own.column) return false;
    const before = beforeCursor(cell) ?? "";
    const writing = writingAt(before);
    if (!writing?.wantsValue || writing.word) return false;
    // "=Cards!" may be there already.
    const started = /(?:(?:\[[^\]]*\]|[\p{L}_][\p{L}\p{M}\p{N}_]*)\.)?(?:\[[^\]]*\]|[\p{L}\p{N}_][\p{L}\p{M}\p{N}_ ]*)!$/u.exec(before)?.[0] ?? "";
    const isColumn = isOwn ? row === 0 || (row === own.row && column !== own.column) : row === 0 && isInTotal(before.slice(0, before.length - started.length));
    const word = isColumn ? columnWord(here.tables[table], column, isOwn ? own.row : 0) : cellName(row, column);
    put(started, `${isOwn ? "" : tableWord(here.tables, table)}${word}`);
    return true;
  };

  // ----- its name -----
  const rename = () => {
    const here = now();
    if (!here || view.state.readOnly) return;
    const input = document.createElement("input");
    input.value = here.table.name ?? "";
    input.placeholder = "Name of this table";
    input.setAttribute("aria-label", "Name of this table");
    input.dir = "auto";
    let line = dom.querySelector<HTMLElement>(".cm-table-name");
    if (!line) {
      line = document.createElement("div");
      line.className = "cm-table-name";
      dom.prepend(line);
    }
    line.replaceChildren(input);
    let isDone = false;
    const finish = (save: boolean) => {
      if (isDone) return;
      isDone = true;
      const place = now();
      const name = cleanName(input.value);
      line.remove();
      if (!place) return;
      if (save && name !== (place.table.name ?? "") && isFreeName(place, name)) nameTable(view, place.place, name);
      const found = foundIn(view);
      const at = now()?.at;
      if (found && at !== undefined) showTitle(dom, titleOf(found.tables, at));
      view.requestMeasure();
    };
    input.addEventListener("input", () => {
      const place = now();
      const isFree = !place || isFreeName(place, cleanName(input.value));
      input.setAttribute("aria-invalid", String(!isFree));
      input.title = isFree ? "" : "Another table has this name";
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
      e.preventDefault();
      if (e.key === "Enter" && input.getAttribute("aria-invalid") === "true") return;
      finish(e.key === "Enter");
      const cell = cellIn(dom, last);
      if (cell) putCursor(cell);
    });
    view.requestMeasure();
    // After the menu that it was chosen in, which gives the focus back.
    setTimeout(() => (input.focus(), input.select()), 0);
  };
  /** The name of a column when the cursor came to it. */
  let nameBefore = "";
  const keepNames = (column: number, before: string) => {
    const here = now();
    if (!here || !isOn("formulas") || here.table.rows[0][column] === before) return;
    rewrite(view, here, followName(here, column, before));
  };
  /** Its letter and its number stand out. */
  const markNames = (cell: HTMLElement | null) => {
    for (const el of dom.querySelectorAll("[data-here]")) el.removeAttribute("data-here");
    if (!cell) return;
    const { row, column } = targetOf(cell);
    cellIn(dom, { row: 0, column })?.setAttribute("data-here", "");
    cellIn(dom, { row, column: 0 })?.setAttribute("data-here", "");
    // The first cell of the table has both.
    dom.dataset.here = `${row ? "" : "row "}${column ? "" : "column"}`;
  };

  /** The Markdown of a cell, to write in it. False when it looks like that already, and the cursor can stay. */
  const showText = (cell: HTMLElement) => {
    const text = cell.dataset.text ?? "";
    cell.dataset.raw = "yes";
    if (readCell(cell) === text && !cell.querySelector("*")) return false;
    cell.textContent = text;
    return true;
  };

  dom.addEventListener("focusin", (e) => {
    const cell = cellOf(e);
    if (!cell) return;
    last = targetOf(cell);
    takers.set(view, takeCell);
    if (!last.row) nameBefore = cell.dataset.text ?? "";
    markNames(cell);
    if (showText(cell)) putCursor(cell);
  });
  dom.addEventListener("focusout", (e) => {
    const cell = cellOf(e);
    help.close();
    markNames(null);
    if (!cell?.isConnected) return;
    const { row, column } = targetOf(cell);
    showCell(cell, cell.dataset.text ?? "", latest.get(dom)?.get(`${row},${column}`), options);
    // After the focus has moved, which this could disturb.
    if (!row) setTimeout(keepNames, 0, column, nameBefore);
    view.requestMeasure();
  });
  dom.addEventListener("input", (e) => {
    const cell = cellOf(e);
    const here = now();
    if (!cell || !here || (e as InputEvent).isComposing) return;
    save(cell, here.place);
    suggest(cell);
  });
  dom.addEventListener("compositionend", (e) => {
    const cell = cellOf(e);
    const here = now();
    if (!cell || !here) return;
    save(cell, here.place);
    suggest(cell);
  });
  function save(cell: HTMLElement, { from, to }: Place) {
    const { row, column } = targetOf(cell);
    const before = view.state.sliceDoc(from, to);
    const after = tables.setCell(before, row, column, readCell(cell));
    cell.dataset.text = readCell(cell).trim();
    if (before === after) return;
    let start = 0;
    while (before[start] === after[start] && start < Math.min(before.length, after.length)) start++;
    let end = 0;
    while (end < Math.min(before.length, after.length) - start && before.at(-1 - end) === after.at(-1 - end)) end++;
    view.dispatch({ changes: { from: from + start, to: to - end, insert: after.slice(start, after.length - end) }, userEvent: "input.type" });
  }
  // The note has its own history, in which the cells are too.
  dom.addEventListener("beforeinput", (e) => {
    if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return;
    e.preventDefault();
    (e.inputType === "historyUndo" ? undo : redo)(view);
  });

  dom.addEventListener("keydown", (e) => {
    const cell = cellOf(e);
    if (!cell || e.isComposing) return;
    const here = now();
    if (!here) return;
    const { place, table } = here;
    const { row, column } = targetOf(cell);
    const [rows, columns] = [table.rows.length, table.align.length];
    const done = () => (e.preventDefault(), e.stopPropagation());
    const go = (target: Target) => (done(), goTo(view, place, target));

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "z" || key === "y") {
        done();
        (key === "y" || e.shiftKey ? redo : undo)(view);
      }
      // For the browser, these are about the whole note.
      if ((key === "home" || key === "end") && !e.shiftKey) {
        done();
        putCursor(cell, key === "home");
      }
      if (key === "a") {
        done();
        // Once for the text of the cell, and again for the whole table.
        const all = readCell(cell).trim();
        if (!all || window.getSelection()?.toString().trim() === all) selection.selectAll();
        else window.getSelection()?.selectAllChildren(cell);
      }
      return;
    }
    if (e.altKey) return;
    if (!e.shiftKey && help.onKey(e.key)) return done();
    if (e.key === "Tab") {
      const next = row * columns + column + (e.shiftKey ? -1 : 1);
      if (next < 0) return done(), leave(view, place, false);
      if (next >= rows * columns) return done(), rewrite(view, here, changes.addRow(here, rows), { row: rows, column: 0 });
      return go({ row: Math.floor(next / columns), column: next % columns });
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (row < rows - 1) return go({ row: row + 1, column });
      done();
      // Enter in an empty last row ends the table, as it ends a list.
      if (row && changes.isUntouched(here, row)) {
        rewrite(view, here, changes.removeRow(here, row));
        const after = placeOf(view, dom);
        return after && leave(view, after, true);
      }
      return rewrite(view, here, changes.addRow(here, rows), { row: rows, column });
    }
    if (e.key === "Escape") return done(), leave(view, place, true);
    if (e.shiftKey) return;
    if (e.key === "ArrowDown" && atEdge(cell, true)) return row < rows - 1 ? go({ row: row + 1, column }) : (done(), leave(view, place, true));
    if (e.key === "ArrowUp" && atEdge(cell, false)) return row ? go({ row: row - 1, column }) : (done(), leave(view, place, false));
    const back = getComputedStyle(cell).direction === "rtl" ? "ArrowRight" : "ArrowLeft";
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const by = e.key === back ? -1 : 1;
    const next = row * columns + column + by;
    if (textBeside(cell, by > 0) || next < 0 || next >= rows * columns) return;
    go({ row: Math.floor(next / columns), column: next % columns, atStart: by > 0 });
  });

  dom.addEventListener("mousedown", (e) => {
    const target = e.target as Element;
    // The cell keeps the focus, and with it the keyboard on the screen.
    if (target.closest("button") || edgeAt(e)) return e.preventDefault();
    const link = target.closest<HTMLElement>("a");
    const cell = cellOf(e);
    const here = cell && now();
    if (!link && here && e.button === 0 && !view.state.readOnly && takers.get(view)?.(here.at, targetOf(cell))) return e.preventDefault();
    // The browser would look for the place of the cursor in the text that was there before.
    if (!link && cell && e.button === 0 && cell !== document.activeElement && !view.state.readOnly && showText(cell)) {
      e.preventDefault();
      putCursor(cell);
      const at = document.caretPositionFromPoint?.(e.clientX, e.clientY);
      if (at && cell.contains(at.offsetNode)) window.getSelection()?.collapse(at.offsetNode, at.offset);
    }
    if (!link || e.button !== 0) return;
    e.preventDefault();
    if (link.dataset.href) options.openLink(link.dataset.href, e.ctrlKey || e.metaKey);
    else if (/^https?:/.test(link.getAttribute("href") ?? "")) window.open(link.getAttribute("href")!, "_blank", "noopener,noreferrer");
  });
  dom.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target.closest("a")) e.preventDefault();
    const edge = view.state.readOnly ? null : edgeAt(e);
    if (edge) {
      // With a finger there are no keys for what is selected, so its menu comes at once.
      if ((e as PointerEvent).pointerType === "mouse") return selection.selectLine(edge.axis, edge.target, e.shiftKey);
      return openEdge(e, edge.axis, edge.target);
    }
    const action = target.closest<HTMLElement>("button")?.dataset.action;
    if (action === "name") return rename();
    const here = now();
    if (!action || !here) return;
    const [rows, columns] = [here.table.rows.length, here.table.align.length];
    if (action === "row") return rewrite(view, here, changes.addRow(here, rows), { row: rows, column: 0 });
    if (action === "column") return rewrite(view, here, changes.addColumn(here, columns), { row: 0, column: columns });
    const box = target.closest("button")!.getBoundingClientRect();
    openMenu({ clientX: box.left, clientY: box.bottom + 4 }, { row: Math.min(last.row, rows - 1), column: Math.min(last.column, columns - 1) });
  });
  dom.addEventListener("contextmenu", (e) => {
    const cell = cellOf(e);
    // With text selected, the browser's own menu has "Copy".
    if (!cell || view.state.readOnly || !window.getSelection()?.isCollapsed) return;
    e.preventDefault();
    e.stopPropagation();
    const edge = edgeAt(e);
    if (edge) openEdge(e, edge.axis, edge.target);
    else openMenu(e, targetOf(cell));
  });
}

/** Arrow keys and deleting go into a table that is in the way, instead of over it or through it. */
function enter(forward: boolean, by: "line" | "char" | "delete") {
  return (view: EditorView) => {
    const { selection, doc } = view.state;
    const { main } = selection;
    if (!main.empty || selection.ranges.length > 1) return false;
    const line = doc.lineAt(main.head);
    const place = foundIn(view)?.places.find((p) => (forward ? p.start === line.to + 1 : p.to === line.from - 1));
    if (!place) return false;
    if (by === "line") {
      const next = view.moveVertically(main, forward);
      // The line can be so long that it goes on below.
      if (next.head !== main.head && next.head >= line.from && next.head <= line.to) return false;
    } else if (main.head !== (forward ? line.to : line.from)) return false;
    // The last empty line between two tables stays: without it they would be one.
    const isBetween = foundIn(view)?.places.some((p) => (forward ? p.to === line.from - 1 : p.start === line.to + 1));
    if (by === "delete" && !line.length && !isBetween) {
      view.dispatch({ changes: forward ? { from: line.from, to: line.to + 1 } : { from: line.from - 1, to: line.to }, userEvent: "delete" });
    }
    const now = foundIn(view)?.places.find((p) => (forward ? p.start >= Math.min(place.start, main.head) : p.start === place.start));
    if (!now) return false;
    const rows = tables.parseTable(view.state.sliceDoc(now.from, now.to)).rows;
    return goTo(view, now, forward ? { row: 0, column: 0, atStart: true } : { row: rows.length - 1, column: by === "line" ? 0 : rows[0].length - 1 });
  };
}

/** What is written directly below a table would be a row of it, so it gets an empty line above. */
const keepApart = (field: StateField<Found>) =>
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !tr.isUserEvent("input")) return tr;
    const { doc } = tr.startState;
    const typed: { at: number; text: string }[] = [];
    let others = 0;
    tr.changes.iterChanges((from, to, _start, _end, text) => {
      const line = doc.lineAt(from);
      const isBelow = tr.startState.field(field).places.some((p) => p.to === line.from - 1);
      if (from === to && !line.length && text.line(1).text.trim() && isBelow) typed.push({ at: from, text: text.toString() });
      else others++;
    });
    if (typed.length !== 1 || others) return tr;
    const [{ at, text }] = typed;
    const { anchor, head } = tr.newSelection.main;
    const userEvent = tr.annotation(Transaction.userEvent);
    return { changes: { from: at, insert: `\n${text}` }, selection: { anchor: anchor + 1, head: head + 1 }, effects: tr.effects, scrollIntoView: tr.scrollIntoView, userEvent };
  });

/** Formulas about other tables go on using the same ones, when tables are added, deleted, moved or named. */
const keepReferences = (field: StateField<Found>) =>
  EditorState.transactionFilter.of((tr) => {
    // Undoing brings back the formulas, too.
    if (!tr.docChanged || !["input", "delete", "move"].some((event) => tr.isUserEvent(event))) return tr;
    const before = tr.startState.field(field);
    if (!before.tables.some(({ rows }) => rows.some((r) => r.some((text) => isFormula(text) && text.includes("!"))))) return tr;
    const places = placesIn(tr.newDoc);
    const now = before.places.map(({ from, to }) => {
      const [start, end] = [tr.changes.mapPos(from, 1), tr.changes.mapPos(to, -1)];
      return start >= end ? null : places.findIndex((p) => p.from <= end && p.to >= start);
    });
    const isInserted = ({ from, to }: Place) => {
      let isIn = false;
      tr.changes.iterChangedRanges((_a, _b, start, end) => void (isIn ||= start <= from && end >= to));
      return isIn;
    };
    // One that is being typed or repaired as text is not a table for a moment. What is meant is not certain then.
    if (now.includes(-1) || places.some((p, i) => !now.includes(i) && !isInserted(p))) return tr;
    const tablesNow = tablesAt(tr.newDoc, places);
    const next = followTables(before.tables, tablesNow, (at) => now[at]);
    const changes = next.flatMap((table, i) => (isSameTable(table, tablesNow[i]) ? [] : [{ from: places[i].from, to: places[i].to, insert: tables.writeTable(table) }]));
    return changes.length ? [tr, { changes, sequential: true }] : tr;
  });

/** Undoing brings back the formulas in other notes, too. */
const movesUndone = (field: StateField<Found>) =>
  invertedEffects.of((tr) => tr.effects.flatMap((e) => (e.is(cellsMoved) ? [cellsMoved.of(takenBack(e.value, tr.state.field(field).tables))] : [])));

/** Tells the styles how much is empty on the right of the text, up to the edge of the pane. */
const freeSpace = ViewPlugin.define((view) => {
  const pane = view.dom.closest(".markdown-source-view-container");
  const measure = () =>
    view.requestMeasure({
      key: "free-space",
      read: () => (pane ? pane.getBoundingClientRect().left + pane.clientWidth - view.dom.getBoundingClientRect().right : 0),
      write: (space) => view.dom.style.setProperty("--free-space", `${Math.max(0, Math.floor(space))}px`),
    });
  // The pane can change without the editor, whose lines have a longest length.
  const sizes = new ResizeObserver(measure);
  if (pane) sizes.observe(pane);
  return { destroy: () => sizes.disconnect() };
});

export function tableEditing(options: TableOptions): Extension {
  const field = StateField.define<Found>({
    create: (state) => find(state, options),
    update: (value, tr) => {
      const isNew = tr.effects.some((e) => e.is(othersChanged)) && value.tables.some(({ rows }) => rows.some((r) => r.some((text) => isFormula(text) && text.includes("."))));
      return tr.docChanged || tr.selection || isNew ? find(tr.state, options, value, isNew) : value;
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.shown), EditorView.atomicRanges.of((view) => view.state.field(f, false)?.shown ?? Decoration.none)],
  });
  return [
    field,
    freeSpace,
    keepApart(field),
    keepReferences(field),
    movesUndone(field),
    EditorView.updateListener.of(({ transactions }) => {
      for (const tr of transactions) for (const e of tr.effects) if (e.is(cellsMoved)) options.onMoved?.(e.value);
    }),
    EditorView.updateListener.of(({ view }) => void fields.set(view, field)),
    Prec.high(
      keymap.of([
        { key: "ArrowDown", run: enter(true, "line") },
        { key: "ArrowUp", run: enter(false, "line") },
        { key: "ArrowRight", run: enter(true, "char") },
        { key: "ArrowLeft", run: enter(false, "char") },
        { key: "Delete", run: enter(true, "delete") },
        { key: "Backspace", run: enter(false, "delete") },
      ]),
    ),
    EditorView.domEventHandlers({
      paste(event, view) {
        const table = view.state.readOnly ? null : tables.tableFromTabs(event.clipboardData?.getData("text/plain") ?? "");
        if (!table) return false;
        event.preventDefault();
        putTable(view, table);
        return true;
      },
    }),
  ];
}

/** Puts a table at the cursor, with an empty line around it, and returns where it is. */
function putTable(view: EditorView, table: Table) {
  const { doc, selection } = view.state;
  const { from, to } = selection.main;
  const line = doc.lineAt(to);
  const [before, after] = [doc.sliceString(doc.lineAt(from).from, from), doc.sliceString(to, line.to)];
  const above = doc.lineAt(from).number > 1 && doc.line(doc.lineAt(from).number - 1).text.trim();
  const below = line.number < doc.lines && doc.line(line.number + 1).text.trim();
  const start = before.trim() ? "\n\n" : above ? "\n" : "";
  const end = after.trim() ? "\n\n" : below ? "\n" : "";
  const text = tables.writeTable(table);
  const at = from + start.length;
  view.dispatch({ changes: { from, to, insert: start + text + end }, selection: { anchor: at + text.length }, scrollIntoView: true, userEvent: "input.table" });
  return at;
}

export function insertTable(view: EditorView) {
  if (view.state.readOnly) return;
  const at = putTable(view, tables.emptyTable(3, 3));
  const place = foundIn(view)?.places.find((p) => p.from === at);
  if (!place || !goTo(view, place, { row: 0, column: 0 })) view.focus();
}
