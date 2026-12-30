// Tables in the editor. Each is shown as a real table, whose cells are written in directly; the note keeps the Markdown.
// With the cursor inside its text, such as after a search, the text itself is shown.

import { redo, undo } from "@codemirror/commands";
import { EditorState, type Extension, Prec, type Range, StateField, Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, WidgetType } from "@codemirror/view";
import { dragCard } from "@/lib/cardDrag";
import { isOn } from "@/lib/features";
import { calculate, cellName, columnLetter, columnWord, fillColumn, followName, isFormula, type Result, writingAt } from "@/lib/formulas";
import * as changes from "@/lib/tableChanges";
import * as tables from "@/lib/tables";
import type { Table } from "@/lib/tables";
import { formulaHelp } from "./formulaHelp";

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
  showMenu: (at: { clientX: number; clientY: number }, items: TableMenuItem[], title: string) => void;
}

interface Place {
  from: number;
  to: number;
}
interface Found {
  places: Place[];
  shown: DecorationSet;
}

/** A cell: its row and column, and whether the cursor goes to its start. */
interface Target {
  row: number;
  column: number;
  atStart?: boolean;
}

const cellIn = (dom: Element, { row, column }: Target) => dom.querySelector<HTMLElement>(`[data-cell="${row},${column}"]`);
const readCell = (cell: HTMLElement) => cell.innerText.replace(/\n$/, "");
/** The sides of a table that can be moved. */
type Axis = "row" | "column";
let madeTables = 0;
/** What each shown table has in it now: its text cannot be asked for while the editor is changing. */
const latest = new WeakMap<HTMLElement, Table>();
const resultsOf = (table: Table) => (isOn("formulas") ? calculate(table) : new Map<string, Result>());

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

class TableWidget extends WidgetType {
  readonly table: Table;
  constructor(
    readonly source: string,
    readonly options: TableOptions,
  ) {
    super();
    this.table = tables.parseTable(source);
  }
  eq(other: TableWidget) {
    return other.source === this.source;
  }
  get estimatedHeight() {
    return this.table.rows.length * 36 + 40;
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
    const results = resultsOf(this.table);
    latest.set(dom, this.table);
    if (dom.dataset.size !== `${rows.length},${align.length}`) this.fill(dom, view);
    else rows.forEach((r, row) => r.forEach((text, column) => this.fillCell(cellIn(dom, { row, column })!, text, column, results.get(`${row},${column}`))));
    return true;
  }

  private fill(dom: HTMLElement, view: EditorView) {
    const { rows, align } = this.table;
    dom.dataset.size = `${rows.length},${align.length}`;
    const results = resultsOf(this.table);
    latest.set(dom, this.table);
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

function find(state: EditorState, options: TableOptions): Found {
  const { doc, selection } = state;
  const places: Place[] = [];
  const shown: Range<Decoration>[] = [];
  for (const lines of tables.findTables(doc.iterLines())) {
    const from = doc.line(lines.from + 1).from;
    const to = doc.line(lines.to).to;
    places.push({ from, to });
    const inside = (at: number) => at > from && at < to;
    if (selection.ranges.some((r) => inside(r.from) || inside(r.to))) continue;
    shown.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), options), block: true }).range(from, to));
  }
  return { places, shown: Decoration.set(shown) };
}

/** Set when the extension is on, for the commands below. */
const fields = new WeakMap<EditorView, StateField<Found>>();
const foundIn = (view: EditorView) => fields.get(view) && view.state.field(fields.get(view)!, false);

const placeOf = (view: EditorView, dom: HTMLElement) => {
  const at = view.posAtDOM(dom);
  return foundIn(view)?.places.find((p) => p.from <= at && at <= p.to);
};
const domOf = (view: EditorView, place: Place) => [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-table")].find((d) => placeOf(view, d)?.from === place.from);

function goTo(view: EditorView, place: Place, target: Target) {
  const dom = domOf(view, place);
  const cell = dom && cellIn(dom, target);
  if (cell) putCursor(cell, target.atStart);
  return !!cell;
}

/** Writes the table anew, and goes to a cell of it. */
function rewrite(view: EditorView, place: Place, table: Table | null, target?: Target) {
  const { doc } = view.state;
  if (table) {
    view.dispatch({ changes: { from: place.from, to: place.to, insert: tables.writeTable(table) }, userEvent: "input.table" });
    if (target) goTo(view, place, target);
    return;
  }
  // The line it was on goes, too.
  const to = Math.min(doc.length, place.to + 1);
  view.dispatch({ changes: { from: place.from, to }, selection: { anchor: place.from }, userEvent: "delete.table" });
  view.focus();
}

/** Puts the cursor of the note above or below a table. There is always a line for it. */
function leave(view: EditorView, place: Place, below: boolean) {
  const { doc } = view.state;
  const line = below ? doc.lineAt(place.to) : doc.lineAt(place.from);
  if (below && line.number === doc.lines) view.dispatch({ changes: { from: place.to, insert: "\n" }, selection: { anchor: place.to + 1 }, userEvent: "input" });
  else if (!below && line.number === 1) view.dispatch({ changes: { from: 0, insert: "\n" }, selection: { anchor: 0 }, userEvent: "input" });
  else view.dispatch({ selection: { anchor: below ? line.to + 1 : line.from - 1 }, scrollIntoView: true });
  view.focus();
}

/** What can be done with a table from one of its cells. */
function menusFor(view: EditorView, place: Place, table: Table, { row, column }: Target, startFormula: () => void) {
  const { rows, align } = table;
  const to = (next: Table, target: Target) => () => rewrite(view, place, next, target);
  const alignment = (["left", "center", "right"] as const).filter((a) => (align[column] ?? "left") !== a);
  const text = rows[row][column];
  const canCalculate = !!row && isOn("formulas");
  const formula: TableMenuItem[] = [
    ...(canCalculate && !text ? [{ title: "Write a formula", onClick: startFormula }] : []),
    ...(canCalculate && isFormula(text) && rows.length > 2 ? [{ title: "Use this formula in the whole column", onClick: to(fillColumn(table, row, column), { row, column }) }] : []),
  ];
  const ofRow: TableMenuItem[] = [
    ...(row ? [{ title: "Add row above", onClick: to(changes.addRow(table, row), { row, column }) }] : []),
    { title: "Add row below", onClick: to(changes.addRow(table, row + 1), { row: row + 1, column }) },
    ...(row > 1 ? [{ title: "Move row up", onClick: to(changes.moveRow(table, row, row - 1), { row: row - 1, column }) }] : []),
    ...(row && row < rows.length - 1 ? [{ title: "Move row down", onClick: to(changes.moveRow(table, row, row + 1), { row: row + 1, column }) }] : []),
    ...(row ? [{ title: "Delete row", danger: true, onClick: to(changes.removeRow(table, row), { row: Math.min(row, rows.length - 2), column }) }] : []),
  ];
  const ofColumn: TableMenuItem[] = [
    { title: "Add column before", onClick: to(changes.addColumn(table, column), { row, column }) },
    { title: "Add column after", onClick: to(changes.addColumn(table, column + 1), { row, column: column + 1 }) },
    ...(column ? [{ title: "Move column back", onClick: to(changes.moveColumn(table, column, column - 1), { row, column: column - 1 }) }] : []),
    ...(column < align.length - 1 ? [{ title: "Move column on", onClick: to(changes.moveColumn(table, column, column + 1), { row, column: column + 1 }) }] : []),
    { title: "Sort A to Z", onClick: to(changes.sortBy(table, column, false), { row: 0, column }) },
    { title: "Sort Z to A", onClick: to(changes.sortBy(table, column, true), { row: 0, column }) },
    ...alignment.map((a) => ({ title: `Align ${a}`, onClick: to(tables.alignColumn(table, column, a), { row, column }) })),
    ...(align.length > 1 ? [{ title: "Delete column", danger: true, onClick: to(changes.removeColumn(table, column), { row, column: Math.max(0, column - 1) }) }] : []),
  ];
  const all: TableMenuItem[] = [
    ...(formula.length ? [...formula, { separator: true }] : []),
    ...ofRow,
    { separator: true },
    ...ofColumn,
    { separator: true },
    { title: "Edit as text", onClick: () => (view.dispatch({ selection: { anchor: place.from + 1 } }), view.focus()) },
    { title: "Delete table", danger: true, onClick: () => rewrite(view, place, null) },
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
  const now = () => {
    if (!dom.isConnected) return undefined;
    const place = placeOf(view, dom);
    return place && { place, table: tables.parseTable(view.state.sliceDoc(place.from, place.to)) };
  };
  const openMenu = (at: { clientX: number; clientY: number }, target: Target) => {
    const here = now();
    if (here && !view.state.readOnly) options.showMenu(at, menusFor(view, here.place, here.table, target, () => startFormula(target)).all, isOn("formulas") ? `Cell ${cellName(target.row, target.column)}` : "Table");
  };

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
    options.showMenu(at, menusFor(view, here.place, here.table, target, () => {})[axis], name);
  };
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
        if (here) rewrite(view, here.place, (axis === "row" ? changes.moveRow : changes.moveColumn)(here.table, from, to));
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
  const active = () => (dom.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>("[data-cell]") : null);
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
    if (here) help.update(cell, here.table, row, column, before!);
    else help.close();
  }
  function startFormula(target: Target) {
    const cell = cellIn(dom, target);
    if (!cell) return;
    putCursor(cell);
    put("", "=");
  }
  /** As in other spreadsheets: where a value is missing in a formula, a press on another cell puts that one in. */
  const takeCell = (cell: HTMLElement) => {
    const from = active();
    if (!from || from === cell || !isOn("formulas") || !targetOf(from).row) return false;
    const writing = writingAt(beforeCursor(from) ?? "");
    const here = now();
    if (!here || !writing?.wantsValue || writing.word) return false;
    const [own, other] = [targetOf(from), targetOf(cell)];
    put("", other.row === 0 || (other.row === own.row && other.column !== own.column) ? columnWord(here.table, other.column, own.row) : cellName(other.row, other.column));
    return true;
  };
  /** The name of a column when the cursor came to it. */
  let nameBefore = "";
  const keepNames = (column: number, before: string) => {
    const here = now();
    if (!here || !isOn("formulas") || here.table.rows[0][column] === before) return;
    const next = followName(here.table, column, before);
    if (next.rows.some((r, i) => r.some((text, c) => text !== here.table.rows[i][c]))) rewrite(view, here.place, next);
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
    const table = latest.get(dom);
    showCell(cell, cell.dataset.text ?? "", table && resultsOf(table).get(`${row},${column}`), options);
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
        window.getSelection()?.selectAllChildren(cell);
      }
      return;
    }
    if (e.altKey) return;
    if (!e.shiftKey && help.onKey(e.key)) return done();
    if (e.key === "Tab") {
      const next = row * columns + column + (e.shiftKey ? -1 : 1);
      if (next < 0) return done(), leave(view, place, false);
      if (next >= rows * columns) return done(), rewrite(view, place, tables.addRow(table, rows), { row: rows, column: 0 });
      return go({ row: Math.floor(next / columns), column: next % columns });
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (row < rows - 1) return go({ row: row + 1, column });
      done();
      // Enter in an empty last row ends the table, as it ends a list.
      if (row && table.rows[row].every((c) => !c)) {
        rewrite(view, place, tables.removeRow(table, row));
        const after = placeOf(view, dom);
        return after && leave(view, after, true);
      }
      return rewrite(view, place, tables.addRow(table, rows), { row: rows, column });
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
    if (!link && cell && e.button === 0 && !view.state.readOnly && takeCell(cell)) return e.preventDefault();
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
    if (edge) return openEdge(e, edge.axis, edge.target);
    const action = target.closest<HTMLElement>("button")?.dataset.action;
    const here = now();
    if (!action || !here) return;
    const [rows, columns] = [here.table.rows.length, here.table.align.length];
    if (action === "row") return rewrite(view, here.place, tables.addRow(here.table, rows), { row: rows, column: 0 });
    if (action === "column") return rewrite(view, here.place, tables.addColumn(here.table, columns), { row: 0, column: columns });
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
    const place = foundIn(view)?.places.find((p) => (forward ? p.from === line.to + 1 : p.to === line.from - 1));
    if (!place) return false;
    if (by === "line") {
      const next = view.moveVertically(main, forward);
      // The line can be so long that it goes on below.
      if (next.head !== main.head && next.head >= line.from && next.head <= line.to) return false;
    } else if (main.head !== (forward ? line.to : line.from)) return false;
    // The last empty line between two tables stays: without it they would be one.
    const isBetween = foundIn(view)?.places.some((p) => (forward ? p.to === line.from - 1 : p.from === line.to + 1));
    if (by === "delete" && !line.length && !isBetween) {
      view.dispatch({ changes: forward ? { from: line.from, to: line.to + 1 } : { from: line.from - 1, to: line.to }, userEvent: "delete" });
    }
    const now = foundIn(view)?.places.find((p) => (forward ? p.from >= Math.min(place.from, main.head) : p.from === place.from));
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
    update: (value, tr) => (tr.docChanged || tr.selection ? find(tr.state, options) : value),
    provide: (f) => [EditorView.decorations.from(f, (v) => v.shown), EditorView.atomicRanges.of((view) => view.state.field(f, false)?.shown ?? Decoration.none)],
  });
  return [
    field,
    freeSpace,
    keepApart(field),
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
