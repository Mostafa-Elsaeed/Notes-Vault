// The first line of a task's note, which has all about the task in it. What is written there by hand, in words or with symbols, becomes
// fields when the line is left.

import { startCompletion } from "@codemirror/autocomplete";
import { EditorState, type Extension, StateField, Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { editsBetween } from "@/lib/merge";
import { habitList, isHabitList, listName } from "@/lib/tasks/lists";
import { settleNote } from "@/lib/tasks/finish";
import type { Status } from "@/lib/tasks/lines";
import { headOf, hiddenDays, partsOf, startOf } from "@/lib/tasks/note";
import { key } from "@/lib/vault/paths";

/** The note that is open, when it is in the folder with tasks. */
export interface TaskNote {
  name: string;
  /** Where it is. */
  list: string;
  written: Date;
  moveTo: (list: string) => void;
}

/** Null when the note is no task. */
export function headIn(state: EditorState) {
  const { before, line } = partsOf(state.doc.toString());
  return { from: before.length, to: before.length + line.length, text: line };
}

class Hint extends WidgetType {
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-placeholder";
    el.textContent = "Write anything about this task…";
    return el;
  }
  eq() {
    return true;
  }
}

class AddWidget extends WidgetType {
  toDOM(view: EditorView) {
    const el = document.createElement("button");
    el.className = "task-field-add";
    el.textContent = "+";
    el.title = "Add a reminder, a priority, …";
    el.setAttribute("aria-label", "Add a field");
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const { to, text } = headIn(view.state);
      const space = /\s$/.test(text) ? "" : " ";
      view.focus();
      view.dispatch({ changes: { from: to, insert: space }, selection: { anchor: to + space.length } });
      startCompletion(view);
    });
    return el;
  }
  eq() {
    return true;
  }
  ignoreEvent() {
    return true;
  }
}

/** The days on which it was done stay in the text, out of reach of the cursor. */
const days = StateField.define<number>({
  create: (state) => hiddenDays(state.doc.toString()),
  update: (value, tr) => (tr.docChanged ? hiddenDays(tr.newDoc.toString()) : value),
  provide: (field) => EditorView.decorations.from(field, (to) => (to ? Decoration.set([Decoration.replace({ block: true }).range(0, to - 1)]) : Decoration.none)),
});
const keepOut = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection) return tr;
  const to = tr.docChanged ? hiddenDays(tr.newDoc.toString()) : (tr.startState.field(days, false) ?? 0);
  if (!tr.selection.ranges.some((r) => r.from < to)) return tr;
  const { main } = tr.selection;
  return [tr, { selection: { anchor: Math.max(main.anchor, to), head: Math.max(main.head, to) }, sequential: true }];
});
const keepText = EditorState.changeFilter.of((tr) => {
  const to = tr.startState.field(days, false);
  return !to || !["input", "delete", "move"].some((what) => tr.isUserEvent(what)) || [0, to];
});

const extras = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.focusChanged) this.decorations = this.build(u.view);
    }
    build({ state, hasFocus }: EditorView) {
      const source = state.doc.toString();
      if (state.readOnly || !headOf(source, new Date())) return Decoration.none;
      const { from, to } = headIn(state);
      const { head } = state.selection.main;
      const isIn = hasFocus && head >= from && head <= to;
      const start = startOf(source);
      return Decoration.set([
        ...(isIn ? [] : [Decoration.widget({ widget: new AddWidget(), side: 1 }).range(to)]),
        ...(start > to && !source.slice(start).trim() ? [Decoration.widget({ widget: new Hint(), side: 1 }).range(start)] : []),
      ]);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
/** How it looks, together with the live preview. */
export const taskHeadLook: Extension = [days, keepOut, keepText, extras];

export const taskHead = (note: () => TaskNote | null | undefined): Extension =>
  ViewPlugin.fromClass(
    class {
      /** While the line is being written: when that was, and what the task was before. */
      typed: { when: Date; was?: Status } | null = null;

      constructor(readonly view: EditorView) {
        // A line in words, or with a list that has another name now, is put right when the note is opened.
        setTimeout(() => this.settle());
      }

      update(u: ViewUpdate) {
        if (u.docChanged && u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete")) && note()) {
          const { from, to } = headIn(u.state);
          u.changes.iterChangedRanges((_a, _b, start, end) => {
            if (start <= to && end >= from) this.typed = { when: new Date(), was: this.typed ? this.typed.was : headOf(u.startState.doc.toString(), new Date())?.status };
          });
        }
        // The view cannot be changed while it is updated.
        // It can turn out a moment later that the note is in the folder with tasks: then the preview is set up again.
        if (u.docChanged || u.selectionSet || u.focusChanged || u.transactions.some((t) => t.reconfigured)) setTimeout(() => this.settle());
      }

      settle() {
        const { view, typed } = this;
        const of = note();
        if (!of || !view.dom.isConnected || view.state.readOnly) return;
        const { from, to } = headIn(view.state);
        const { head } = view.state.selection.main;
        if (view.hasFocus && head >= from && head <= to) return;
        const source = view.state.doc.toString();
        const now = typed?.when ?? of.written;
        const is = headOf(source, now);
        if (!is) return;
        this.typed = null;
        const wanted = typed && is.list && key(is.list) !== key(listName(of.list)) ? is.list : null;
        const next = settleNote(source, { name: of.name, now, list: wanted ? (isHabitList(of.list) ? habitList(wanted) : wanted) : of.list, was: typed ? typed.was : undefined });
        if (next !== null && next !== source) {
          view.dispatch({ changes: editsBetween(source, next), annotations: Transaction.addToHistory.of(!!typed) });
        }
        if (wanted) of.moveTo(wanted);
      }
    },
  );

/** Where the cursor starts in a text that is opened. */
export const startIn = startOf;
