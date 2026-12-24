// Obsidian's Editor API (positions are { line, ch }, both 0-based) on top of a CodeMirror 6 view.

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs keep Obsidian's signatures */

import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";

export interface EditorPosition {
  line: number;
  ch: number;
}

export interface EditorRange {
  from: EditorPosition;
  to: EditorPosition;
}

export interface EditorSelectionRange {
  anchor: EditorPosition;
  head: EditorPosition;
}

export interface EditorChange {
  text: string;
  from: EditorPosition;
  to?: EditorPosition;
}

export interface EditorTransaction {
  replaceSelection?: string;
  changes?: EditorChange[];
  selections?: EditorRange[];
  selection?: EditorRange;
}

export class Editor {
  constructor(public cm: EditorView) {}

  private get doc() {
    return this.cm.state.doc;
  }

  posToOffset(pos: EditorPosition): number {
    const lineNo = Math.min(Math.max(pos.line, 0), this.doc.lines - 1);
    const line = this.doc.line(lineNo + 1);
    return line.from + Math.min(Math.max(pos.ch, 0), line.length);
  }

  offsetToPos(offset: number): EditorPosition {
    const clamped = Math.min(Math.max(offset, 0), this.doc.length);
    const line = this.doc.lineAt(clamped);
    return { line: line.number - 1, ch: clamped - line.from };
  }

  getDoc() {
    return this;
  }

  refresh() {
    this.cm.requestMeasure();
  }

  getValue() {
    return this.doc.toString();
  }

  setValue(content: string) {
    this.cm.dispatch({ changes: { from: 0, to: this.doc.length, insert: content } });
  }

  getLine(line: number) {
    return line >= 0 && line < this.doc.lines ? this.doc.line(line + 1).text : "";
  }

  setLine(n: number, text: string) {
    const line = this.doc.line(n + 1);
    this.cm.dispatch({ changes: { from: line.from, to: line.to, insert: text } });
  }

  lineCount() {
    return this.doc.lines;
  }

  lastLine() {
    return this.doc.lines - 1;
  }

  getSelection() {
    const { from, to } = this.cm.state.selection.main;
    return this.cm.state.sliceDoc(from, to);
  }

  somethingSelected() {
    return this.cm.state.selection.ranges.some((r) => !r.empty);
  }

  getRange(from: EditorPosition, to: EditorPosition) {
    return this.cm.state.sliceDoc(this.posToOffset(from), this.posToOffset(to));
  }

  replaceSelection(replacement: string, _origin?: string) {
    this.cm.dispatch(this.cm.state.replaceSelection(replacement));
  }

  replaceRange(replacement: string, from: EditorPosition, to?: EditorPosition, _origin?: string) {
    const a = this.posToOffset(from);
    const b = to ? this.posToOffset(to) : a;
    this.cm.dispatch({ changes: { from: Math.min(a, b), to: Math.max(a, b), insert: replacement } });
  }

  getCursor(which: "from" | "to" | "head" | "anchor" = "head") {
    const range = this.cm.state.selection.main;
    const offset = which === "from" ? range.from : which === "to" ? range.to : which === "anchor" ? range.anchor : range.head;
    return this.offsetToPos(offset);
  }

  listSelections(): EditorSelectionRange[] {
    return this.cm.state.selection.ranges.map((r) => ({ anchor: this.offsetToPos(r.anchor), head: this.offsetToPos(r.head) }));
  }

  setCursor(pos: EditorPosition | number, ch?: number) {
    const p = typeof pos === "number" ? { line: pos, ch: ch ?? 0 } : pos;
    this.cm.dispatch({ selection: { anchor: this.posToOffset(p) }, scrollIntoView: true });
  }

  setSelection(anchor: EditorPosition, head?: EditorPosition) {
    this.cm.dispatch({
      selection: { anchor: this.posToOffset(anchor), head: this.posToOffset(head ?? anchor) },
      scrollIntoView: true,
    });
  }

  setSelections(ranges: EditorSelectionRange[], main?: number) {
    this.cm.dispatch({
      selection: EditorSelection.create(
        ranges.map((r) => EditorSelection.range(this.posToOffset(r.anchor), this.posToOffset(r.head ?? r.anchor))),
        main ?? 0,
      ),
    });
  }

  wordAt(pos: EditorPosition): EditorRange | null {
    const range = this.cm.state.wordAt(this.posToOffset(pos));
    return range ? { from: this.offsetToPos(range.from), to: this.offsetToPos(range.to) } : null;
  }

  transaction(tx: EditorTransaction, _origin?: string) {
    const changes = (tx.changes ?? []).map((c) => ({
      from: this.posToOffset(c.from),
      to: c.to ? this.posToOffset(c.to) : this.posToOffset(c.from),
      insert: c.text,
    }));
    const spec: Parameters<EditorView["dispatch"]>[0] = {};
    if (tx.replaceSelection !== undefined) {
      this.cm.dispatch(this.cm.state.replaceSelection(tx.replaceSelection));
    }
    if (changes.length) spec.changes = changes;
    const selections = tx.selections ?? (tx.selection ? [tx.selection] : []);
    if (selections.length) {
      // Positions are given in the new document.
      const after = changes.length ? this.cm.state.update({ changes }).newDoc : this.doc;
      const toOffset = (p: EditorPosition) => {
        const line = after.line(Math.min(Math.max(p.line, 0), after.lines - 1) + 1);
        return line.from + Math.min(Math.max(p.ch, 0), line.length);
      };
      spec.selection = EditorSelection.create(
        selections.map((s) => EditorSelection.range(toOffset(s.from), toOffset(s.to ?? s.from))),
      );
    }
    if (spec.changes || spec.selection) this.cm.dispatch(spec);
  }

  processLines<T>(
    read: (line: number, lineText: string) => T | null,
    write: (line: number, lineText: string, value: T | null) => EditorChange | void,
  ) {
    const changes: EditorChange[] = [];
    for (let i = 0; i < this.lineCount(); i++) {
      const text = this.getLine(i);
      const change = write(i, text, read(i, text));
      if (change) changes.push(change);
    }
    if (changes.length) this.transaction({ changes });
  }

  getScrollInfo() {
    const s = this.cm.scrollDOM;
    return { top: s.scrollTop, left: s.scrollLeft };
  }

  scrollTo(x?: number | null, y?: number | null) {
    if (x != null) this.cm.scrollDOM.scrollLeft = x;
    if (y != null) this.cm.scrollDOM.scrollTop = y;
  }

  scrollIntoView(range: EditorRange, center?: boolean) {
    this.cm.dispatch({ effects: EditorView.scrollIntoView(this.posToOffset(range.from), { y: center ? "center" : "nearest" }) });
  }

  focus() {
    this.cm.focus();
  }

  blur() {
    this.cm.contentDOM.blur();
  }

  hasFocus() {
    return this.cm.hasFocus;
  }

  undo() {
    undo(this.cm);
  }

  redo() {
    redo(this.cm);
  }

  /** Obsidian returns the link or tag under the cursor; nothing here. */
  getClickableTokenAt(_pos: EditorPosition): { type: string; text: string; start: EditorPosition; end: EditorPosition } | null {
    return null;
  }

  exec(command: string) {
    if (command === "undo") this.undo();
    else if (command === "redo") this.redo();
    else if (command === "goStart") this.setCursor({ line: 0, ch: 0 });
    else if (command === "goEnd") this.setCursor(this.offsetToPos(this.doc.length));
  }
}
