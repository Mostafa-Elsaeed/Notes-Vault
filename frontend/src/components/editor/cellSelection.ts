// Several cells of a table at once: whole columns and rows by their letters and numbers, or some by dragging over them. They are copied,
// cut, pasted and emptied together.

import { type Cell, clearCells, type Copied, copyCells, isIn, movedFormulas, putCells, type Range, rangeOf, readGrid } from "@/lib/cells";
import { copyText } from "@/lib/shares";
import type { Among } from "@/lib/tableNames";
import type { Table } from "@/lib/tables";

interface TableAccess {
  dom: HTMLElement;
  /** The table as it is now, among those of the note. */
  now: () => Among | undefined;
  write: (among: Among, next: Table[]) => void;
  cellOf: (target: Element | null) => Cell | null;
  /** The cell that is written in. */
  active: () => Cell | null;
  goTo: (cell: Cell, all?: boolean) => void;
  history: (step: "undo" | "redo") => void;
}

export type Axis = "row" | "column";

/** What was copied last, and from which table. Only what is still in the clipboard counts. */
let last: (Copied & { dom: HTMLElement }) | null = null;
/** Ends the selection of some table: there is only one at a time. */
let open: (() => void) | null = null;

export class CellSelection {
  private readonly clearThis = () => this.clear();
  private anchor: Cell | null = null;
  private head: Cell | null = null;
  constructor(private readonly at: TableAccess) {
    at.dom.addEventListener("mousedown", (e) => this.onMouseDown(e));
    at.dom.addEventListener("focusin", (e) => at.cellOf(e.target as Element) && this.clear());
    at.dom.addEventListener("paste", (e) => this.onPasteInCell(e));
  }

  get range(): Range | null {
    return this.anchor && this.head && rangeOf(this.anchor, this.head);
  }

  /** @param extend From where the selection began until here. */
  selectLine(axis: Axis, { row, column }: Cell, extend = false) {
    const table = this.table();
    if (!table) return;
    const [rows, columns] = [table.rows.length - 1, table.align.length - 1];
    const from = extend && this.anchor ? this.anchor : { row, column };
    if (axis === "row") this.set({ row: from.row, column: 0 }, { row, column: columns });
    else this.set({ row: 0, column: from.column }, { row: rows, column });
  }
  selectAll() {
    const table = this.table();
    if (table) this.set({ row: 0, column: 0 }, { row: table.rows.length - 1, column: table.align.length - 1 });
  }

  clear() {
    if (!this.anchor) return;
    this.anchor = this.head = null;
    this.paint();
    if (open === this.clearThis) open = null;
    document.removeEventListener("copy", this.onCopy, true);
    document.removeEventListener("cut", this.onCopy, true);
    document.removeEventListener("paste", this.onPaste, true);
    document.removeEventListener("keydown", this.onKey, true);
    document.removeEventListener("mousedown", this.onPressElsewhere, true);
  }

  // ----- for the menus, which have no event of the clipboard -----
  async copy() {
    const copied = this.take();
    if (copied) await copyText(copied.text);
  }
  async cutOut() {
    await this.copy();
    this.empty();
  }
  /** @param at Where the first cell goes. */
  async pasteAt(at: Cell) {
    // Not every browser lets a page read the clipboard. What was copied in Quanta is known anyway.
    const text = await Promise.resolve(navigator.clipboard?.readText?.()).catch(() => undefined);
    this.put(at, text ?? last?.text ?? "");
  }
  empty() {
    const among = this.at.now();
    if (among && this.range) this.at.write(among, clearCells(among, this.range));
    this.paint();
  }

  private table() {
    const among = this.at.now();
    return among && among.tables[among.at];
  }
  private set(anchor: Cell, head: Cell) {
    const isNew = !this.anchor;
    if (open !== this.clearThis) open?.();
    open = this.clearThis;
    this.anchor = anchor;
    this.head = head;
    if (isNew) {
      document.addEventListener("copy", this.onCopy, true);
      document.addEventListener("cut", this.onCopy, true);
      document.addEventListener("paste", this.onPaste, true);
      document.addEventListener("keydown", this.onKey, true);
      document.addEventListener("mousedown", this.onPressElsewhere, true);
    }
    // No cursor in a cell, and no keyboard on the screen. The keys are for the selection now.
    if (this.at.dom.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    window.getSelection()?.removeAllRanges();
    this.at.dom.querySelector<HTMLElement>(".cm-table-scroll")?.focus({ preventScroll: true });
    this.paint();
  }
  private paint() {
    for (const el of this.at.dom.querySelectorAll<HTMLElement>("[data-cell]")) {
      const cell = this.at.cellOf(el);
      el.toggleAttribute("data-selected", !!cell && !!this.range && isIn(this.range, cell));
    }
  }

  private take() {
    const among = this.at.now();
    if (!among || !this.range) return null;
    last = { ...copyCells(among, this.range), dom: this.at.dom };
    return last;
  }
  private put(at: Cell, text: string) {
    const among = this.at.now();
    if (!among || !text) return;
    const isLast = last?.text === text.replace(/\r\n?/g, "\n");
    const grid = isLast ? (last!.dom === this.at.dom ? movedFormulas(among, last!, at) : last!.shown) : readGrid(text);
    this.at.write(among, putCells(among, at, grid));
    this.set(at, { row: at.row + grid.length - 1, column: at.column + Math.max(...grid.map((r) => r.length)) - 1 });
  }

  private onMouseDown(e: MouseEvent) {
    const start = this.at.cellOf(e.target as Element);
    if (!start || e.button !== 0 || e.defaultPrevented) return;
    const active = this.anchor ?? this.at.active();
    if (e.shiftKey && active && (active.row !== start.row || active.column !== start.column)) {
      e.preventDefault();
      // The cell that was pressed must not take the cursor.
      e.stopImmediatePropagation();
      return this.set(active, start);
    }
    // From one cell to another one: inside of one it selects its text.
    const onMove = (ev: MouseEvent) => {
      const over = this.at.cellOf(document.elementFromPoint(ev.clientX, ev.clientY));
      if (!over || (!this.anchor && over.row === start.row && over.column === start.column)) return;
      ev.preventDefault();
      if (this.head?.row !== over.row || this.head.column !== over.column) this.set(start, over);
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }
  private readonly onPressElsewhere = (e: Event) => {
    if (!(e.target as Element).closest?.(".popup, .popup-backdrop") && !this.at.dom.contains(e.target as Node)) this.clear();
  };

  private readonly onCopy = (e: ClipboardEvent) => {
    const copied = this.take();
    if (!copied || !e.clipboardData) return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData("text/plain", copied.text);
    if (e.type === "cut") this.empty();
  };
  private readonly onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData("text/plain");
    if (!text || !this.range) return;
    e.preventDefault();
    e.stopPropagation();
    this.put(this.range.from, text);
  };
  /** With the cursor in one cell. Text without tabs from another app is for this cell alone. */
  private onPasteInCell(e: ClipboardEvent) {
    const cell = this.at.cellOf(e.target as Element);
    const text = e.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!cell || !text) return;
    const isCopied = last?.text === text && (last.shown.length > 1 || last.shown[0].length > 1);
    if (!isCopied && !text.includes("\t")) return;
    e.preventDefault();
    e.stopPropagation();
    this.put(cell, text);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    const table = this.table();
    if (!table || !this.head || !this.anchor) return this.clear();
    // A menu is open, or something else is written in.
    if (document.querySelector(".popup") || /^(?:INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "")) return;
    const done = () => (e.preventDefault(), e.stopPropagation());
    const start = this.range!.from;
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (e.altKey || !"ayz".includes(key)) return;
      done();
      if (key === "a") return this.selectAll();
      this.at.history(key === "y" || e.shiftKey ? "redo" : "undo");
      // The table may have become smaller.
      return this.clear();
    }
    if (e.altKey) return;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      done();
      const from = e.shiftKey ? this.head : this.anchor;
      const next = { row: Math.max(0, Math.min(table.rows.length - 1, from.row + step[0])), column: Math.max(0, Math.min(table.align.length - 1, from.column + step[1])) };
      return e.shiftKey ? this.set(this.anchor, next) : this.leaveTo(next);
    }
    if (e.key === "Delete" || e.key === "Backspace") return done(), this.empty();
    if (e.key === "Escape" || e.key === "Enter" || e.key === "F2" || e.key === "Tab") return done(), this.leaveTo(start);
    // What is typed takes the place of the first cell. The key itself still comes, into that cell.
    if (e.key.length === 1) this.leaveTo(start, true);
  };
  private leaveTo(cell: Cell, all = false) {
    this.clear();
    this.at.goTo(cell, all);
  }
}

/** Whether there is something to paste that is a whole row or column. */
export const copiedLine = (axis: Axis) => !!last?.whole[axis === "row" ? "rows" : "columns"];
