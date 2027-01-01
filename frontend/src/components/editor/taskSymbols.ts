// The symbols of tasks while writing in any note: suggestions after "@", "^", "*", "!", "%", "~" and "#" in the line of a task, and in the
// first line of a note that is one; colours for what is understood; and fields in their place when the line is left.

import { type Completion, type CompletionContext, type CompletionResult, startCompletion } from "@codemirror/autocomplete";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { endWithComma, fieldClass, fieldsIn, type FieldKind, missingFields, SIGNS, writeField } from "@/lib/tasks/fields";
import { boxOf } from "@/lib/tasks/lines";
import { headOf } from "@/lib/tasks/note";
import { parseQuick } from "@/lib/tasks/quick";
import type { StatusLook } from "@/lib/tasks/statuses";
import { suggest, type Suggestion, type Symbol, symbolAt } from "@/lib/tasks/suggest";
import { convertSymbols, taskAtLine } from "@/lib/tasks/symbols";
import { fieldAt } from "./taskFields";
import { headIn } from "./taskHead";

export interface TaskSymbols {
  lists: () => string[];
  tags: () => string[];
  statuses: () => StatusLook[];
  /** The task belongs to a list, and gets a note there. @param index Which task of the note, counted from 0. */
  toList: (index: number, list: string) => void;
}

function taskAt(state: EditorState, pos: number) {
  const line = state.doc.lineAt(pos);
  // Most lines are none, and need no look at the whole note.
  if (!/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX/]\]\s/.test(line.text)) return null;
  const task = taskAtLine(state.doc.toString(), line.number - 1);
  return task && { ...task, from: line.from + task.from, to: line.to };
}

const HEAD_START = new RegExp(String.raw`^\s*[${SIGNS}]\p{L}*:?`, "u");
/** The first line of a note that is a task, or can become one while it is written. */
function headAt(state: EditorState, pos: number) {
  const head = headIn(state);
  if (pos < head.from || pos > head.to) return null;
  return fieldsIn(head.text).length || headOf(state.doc.toString(), new Date()) || HEAD_START.test(head.text) ? head : null;
}

/** "@tomorrow" is written with its name and its date at once. A tag is only itself. */
function written({ kind, insert }: Suggestion): string {
  const q = parseQuick(insert, new Date());
  const value: Partial<Record<Suggestion["kind"], string | null>> = { day: q.due, time: q.time, remind: q.remind, repeat: q.repeat, priority: q.priority, status: q.status, list: q.list };
  return value[kind] ? writeField(kind as FieldKind, value[kind]) : insert;
}
const asOption = (s: Suggestion): Completion => ({ label: s.title, detail: s.note, apply: `${written(s)} ` });

/** @param canBeTask Whether the open note is in the folder with tasks. */
export const symbolCompletion = (options: () => TaskSymbols | undefined, canBeTask: () => boolean) => (context: CompletionContext): CompletionResult | null => {
  const symbols = options();
  const { state, pos } = context;
  const inHead = symbols && canBeTask() ? headAt(state, pos) : null;
  const task = inHead ?? (symbols && taskAt(state, pos));
  if (!symbols || !task || pos < task.from) return null;
  const from = { quick: parseQuick(task.text, new Date(), { symbolsOnly: true }), lists: symbols.lists(), tags: symbols.tags(), statuses: symbols.statuses() };

  // A label was pressed: its value is selected, and all others are offered.
  const chosen = context.explicit && !state.selection.main.empty ? fieldAt(state, pos) : null;
  if (chosen && chosen.kind !== "done") {
    const start = state.sliceDoc(chosen.from, chosen.valueFrom).trimEnd();
    const found = suggest({ symbol: start[0] as Symbol, from: chosen.from - task.from, query: start.slice(1) }, from);
    const line = state.doc.lineAt(chosen.from);
    const end = line.from + endWithComma(line.text, { ...chosen, to: chosen.to - line.from });
    const remove: Completion = { label: `No ${chosen.name.toLowerCase()}`, apply: (view) => view.dispatch({ changes: { from: chosen.from, to: end }, userEvent: "delete" }) };
    return { from: chosen.from, to: chosen.to, filter: false, options: [...found.map((s) => ({ ...asOption(s), apply: written(s) })), ...(chosen.kind === "status" || chosen.kind === "list" ? [] : [remove])] };
  }

  // The + of a task: what is not said about it yet.
  const isAdding = context.explicit && !!inHead && /(?:^|\s)$/.test(state.sliceDoc(task.from, pos));
  const typed = isAdding ? null : symbolAt(state.sliceDoc(task.from, task.to), pos - task.from);
  if (typed) {
    const found = suggest(typed, from);
    return found.length ? { from: task.from + typed.from, filter: false, options: found.map(asOption) } : null;
  }
  if (!isAdding) return null;
  const add = (start: string): Completion["apply"] => (view, _option, at, to) => {
    view.dispatch({ changes: { from: at, to, insert: start }, selection: { anchor: at + start.length }, userEvent: "input.complete" });
    startCompletion(view);
  };
  return { from: pos, filter: false, options: [...missingFields(task.text).filter(({ kind }) => kind !== "status" || from.statuses.length > 0).map(({ name, start }) => ({ label: name, apply: add(start) })), { label: "Tag", apply: add("#") }] };
};

export const taskSymbols = (options: () => TaskSymbols | undefined, canBeTask: () => boolean): Extension =>
  ViewPlugin.fromClass(
    class {
      /** Where it was typed last, and when; null when there is nothing to do. */
      typed: { at: number; when: Date } | null = null;
      decorations: DecorationSet;

      constructor(readonly view: EditorView) {
        this.decorations = this.colours();
      }

      update(u: ViewUpdate) {
        if (this.typed) this.typed = { ...this.typed, at: u.changes.mapPos(this.typed.at, -1) };
        if (u.docChanged && options() && u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete"))) {
          // With Enter, the line that was finished is the one above.
          const before = u.startState.selection.main.head;
          const at = u.changes.mapPos(before, -1);
          if (!this.typed || taskAt(u.state, at)) this.typed = { at, when: new Date() };
        }
        if (u.docChanged || u.selectionSet) this.decorations = this.colours();
        if (this.typed && (u.selectionSet || u.focusChanged || u.docChanged)) setTimeout(() => this.finish());
      }

      colours() {
        const { state } = this.view;
        const { head } = state.selection.main;
        const task = options() && ((canBeTask() && headAt(state, head)) || taskAt(state, head));
        if (!task) return Decoration.none;
        const { marks } = parseQuick(task.text, new Date(), { symbolsOnly: true });
        const fields = fieldsIn(task.text);
        return Decoration.set(
          marks
            .filter((m) => m.kind !== "tag")
            .map((m) => {
              // With a name it has the colour of its value, and the comma after it has none.
              const field = fields.find((f) => f.from === m.from);
              const look = field ? fieldClass(field, "cm-task-symbol") : `cm-task-symbol is-${m.kind}`;
              return Decoration.mark({ class: look }).range(task.from + m.from, task.from + (field?.to ?? m.to));
            }),
        );
      }

      finish() {
        const { view, typed } = this;
        const symbols = options();
        if (!typed || !symbols || !view.dom.isConnected) return;
        const { doc, selection } = view.state;
        const at = Math.min(typed.at, doc.length);
        if (view.hasFocus && doc.lineAt(selection.main.head).number === doc.lineAt(at).number) return;
        this.typed = null;
        const task = taskAt(view.state, at);
        const next = task && convertSymbols(task.text, typed.when);
        if (!next) return;
        const box = next.status ? { from: task.from - 4, to: task.from - 1, insert: boxOf(next.status) } : null;
        view.dispatch({ changes: [...(box && view.state.sliceDoc(box.from, box.from + 1) === "[" ? [box] : []), { from: task.from, to: task.to, insert: next.text }] });
        if (next.list) symbols.toList(task.index, next.list);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
