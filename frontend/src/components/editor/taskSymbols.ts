// The symbols of tasks while writing in any note: suggestions after "@", "^", "!", "~" and "#" in the line of a task, colours
// for what is understood, and marks in their place when the line is left.

import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { parseQuick } from "@/lib/tasks/quick";
import { suggest, symbolAt } from "@/lib/tasks/suggest";
import { convertSymbols, taskAtLine } from "@/lib/tasks/symbols";

export interface TaskSymbols {
  lists: () => string[];
  tags: () => string[];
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

export const symbolCompletion = (options: () => TaskSymbols | undefined) => (context: CompletionContext): CompletionResult | null => {
  const symbols = options();
  const task = symbols && taskAt(context.state, context.pos);
  if (!task || context.pos < task.from) return null;
  const typed = symbolAt(context.state.sliceDoc(task.from, task.to), context.pos - task.from);
  if (!typed) return null;
  const quick = parseQuick(task.text, new Date(), { symbolsOnly: true });
  const found = suggest(typed, { quick, lists: symbols.lists(), tags: symbols.tags() });
  if (!found.length) return null;
  return {
    from: task.from + typed.from,
    filter: false,
    options: found.map((s): Completion => ({ label: s.title, detail: s.note, apply: `${s.insert} ` })),
  };
};

export const taskSymbols = (options: () => TaskSymbols | undefined): Extension =>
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
        const task = options() && taskAt(state, state.selection.main.head);
        if (!task) return Decoration.none;
        const { marks } = parseQuick(task.text, new Date(), { symbolsOnly: true });
        return Decoration.set(marks.filter((m) => m.kind !== "tag").map((m) => Decoration.mark({ class: `cm-task-symbol is-${m.kind}` }).range(task.from + m.from, task.from + m.to)));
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
        view.dispatch({ changes: { from: task.from, to: task.to, insert: next.text } });
        if (next.list) symbols.toList(task.index, next.list);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
