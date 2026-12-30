import { EditorSelection, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { tickRepeating } from "./tick";

/** Writing Markdown with commands: marks around text, and what is at the start of lines. Doing it again takes it back. */

const change = (view: EditorView, spec: Parameters<EditorView["dispatch"]>[0]) => {
  if (!view.state.readOnly) view.dispatch(spec, { userEvent: "input.format", scrollIntoView: true });
};

/** Puts `**` or the like around the selection, or around the word at the cursor. */
export function toggleMark(view: EditorView, mark: string) {
  const { state } = view;
  const { doc } = state;
  const char = mark[0];
  /** How many of the same character are before or after a place: `*` inside of `**` is not italic. */
  const run = (at: number, step: 1 | -1) => {
    let n = 0;
    while (n < 3 && doc.sliceString(step < 0 ? at - n - 1 : at + n, step < 0 ? at - n : at + n + 1) === char) n++;
    return n;
  };
  const isOn = (n: number) => (char !== "*" ? n >= mark.length : mark === "*" ? n === 1 || n === 3 : n >= 2);

  change(
    view,
    state.changeByRange((range) => {
      const word = range.empty ? state.wordAt(range.head) : null;
      let { from, to } = word ?? range;
      // Marks that were selected as well count as around it.
      const text = doc.sliceString(from, to);
      if (!word && text.length > 2 * mark.length && text.startsWith(mark) && text.endsWith(mark) && !(mark === "*" && /^\*\*(?!\*)/.test(text))) {
        from += mark.length;
        to -= mark.length;
      }
      const size = mark.length;
      if (isOn(run(from, -1)) && isOn(run(to, 1))) {
        const moved = (at: number) => at - size;
        const inside = (at: number) => Math.min(to, Math.max(from, at));
        return {
          changes: [
            { from: from - size, to: from },
            { from: to, to: to + size },
          ],
          range: EditorSelection.range(moved(inside(range.anchor)), moved(inside(range.head))),
        };
      }
      return {
        changes: [
          { from, insert: mark },
          { from: to, insert: mark },
        ],
        range: EditorSelection.range(range.anchor + size, range.head + size),
      };
    }),
  );
}

/** Makes the selection the text of a link, with the cursor where the address goes. An address becomes the address. */
export function insertLink(view: EditorView) {
  const { state } = view;
  change(
    view,
    state.changeByRange((range) => {
      const text = state.sliceDoc(range.from, range.to);
      const isAddress = /^https?:\/\/\S+$/.test(text);
      const insert = isAddress ? `[](${text})` : `[${text}]()`;
      const at = range.from + (isAddress || !text ? 1 : insert.length - 1);
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(at) };
    }),
  );
}

function changeLines(view: EditorView, next: (text: string, index: number) => string) {
  const { state } = view;
  const lines = new Map<number, Line>();
  for (const { from, to } of state.selection.ranges) {
    for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.set(n, state.doc.line(n));
  }
  // Empty lines between others stay empty.
  const used = [...lines.values()].filter((l) => lines.size === 1 || l.text.trim());
  const changes = used.flatMap((line, i) => {
    const text = next(line.text, i);
    if (text === line.text) return [];
    // Only the start is replaced, so that the cursor stays where it is in the text.
    let same = 0;
    while (same < Math.min(text.length, line.text.length) && text.at(-1 - same) === line.text.at(-1 - same)) same++;
    return [{ from: line.from, to: line.to - same, insert: text.slice(0, text.length - same) }];
  });
  if (!changes.length) return;
  const set = state.changes(changes);
  change(view, { changes: set, selection: state.selection.map(set, 1) });
}

const LEVEL = /^#{1,6}\s+/;
/** Level 0 is normal text. */
export function setHeading(view: EditorView, level: number) {
  const mark = level ? "#".repeat(level) + " " : "";
  changeLines(view, (text) => {
    const now = LEVEL.exec(text)?.[0] ?? "";
    return (now.trim() === mark.trim() ? "" : mark) + text.slice(now.length);
  });
}

const ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/;
export type ListKind = "bullet" | "number";
export function toggleList(view: EditorView, kind: ListKind) {
  const has = kind === "bullet" ? /^\s*[-*+]\s+(?!\[.\]\s)/ : /^\s*\d+[.)]\s+/;
  const { doc, selection } = view.state;
  const all = has.test(doc.lineAt(selection.main.from).text);
  changeLines(view, (text, i) => {
    const indent = ITEM.exec(text)?.[1] ?? /^\s*/.exec(text)![0];
    const rest = text.replace(ITEM, "").trimStart();
    return indent + (all ? "" : kind === "bullet" ? "- " : `${i + 1}. `) + rest;
  });
}

/** Text becomes a task, a task is done, and a done one is open again. */
export function toggleTask(view: EditorView) {
  const { main } = view.state.selection;
  if (main.empty && tickRepeating(view, main.head)) return;
  changeLines(view, (text) => {
    const task = /^(\s*(?:[-*+]|\d+[.)])\s+\[)(.)(\]\s.*)$/.exec(text) ?? /^(\s*(?:[-*+]|\d+[.)])\s+\[)(.)(\])$/.exec(text);
    if (task) return task[1] + (/[xX]/.test(task[2]) ? " " : "x") + task[3];
    const item = /^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/.exec(text);
    if (item) return `${item[1]}[ ] ${item[2]}`;
    const indent = /^\s*/.exec(text)![0];
    return `${indent}- [ ] ${text.slice(indent.length)}`;
  });
}

export function toggleQuote(view: EditorView) {
  const on = /^>\s?/.test(view.state.doc.lineAt(view.state.selection.main.from).text);
  changeLines(view, (text) => (on ? text.replace(/^>\s?/, "") : `> ${text}`));
}
