// The first line of a task's note is not shown while writing: the card above the text has all that it says.
// It stays in the text, out of reach of the cursor.

import { EditorState, type Extension, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { hiddenHead } from "@/lib/tasks/note";

interface Hidden {
  from: number;
  /** The first place that can be written at. */
  to: number;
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

const hidden = StateField.define<Hidden | null>({
  create: (state) => hiddenHead(state.doc.toString()),
  update(value, tr) {
    if (!tr.docChanged && (value || !tr.selection)) return value;
    const { head } = tr.newSelection.main;
    const next = hiddenHead(tr.newDoc.toString());
    // A line that is being written is not taken away under the cursor.
    return !value && next && head >= next.from && head < next.to ? null : next;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (h) => {
      if (!h) return Decoration.none;
      return Decoration.set([Decoration.replace({ block: true }).range(h.from, h.to - 1)]);
    }),
});

const hint = EditorView.decorations.compute([hidden, "doc"], (state) => {
  const h = state.field(hidden);
  return h && !state.sliceDoc(h.to).trim() ? Decoration.set([Decoration.widget({ widget: new Hint(), side: 1 }).range(h.to)]) : Decoration.none;
});

/** Whoever goes up or selects all stops below the line. */
const keepOut = EditorState.transactionFilter.of((tr) => {
  const now = tr.startState.field(hidden, false);
  if (!now || !tr.selection) return tr;
  const h = tr.docChanged ? hiddenHead(tr.newDoc.toString()) : now;
  if (!h) return tr;
  const inside = (at: number) => at >= h.from && at < h.to;
  if (!tr.selection.ranges.some((r) => inside(r.anchor) || inside(r.head))) return tr;
  const out = (at: number) => (inside(at) ? h.to : at);
  const { main } = tr.selection;
  return [tr, { selection: { anchor: out(main.anchor), head: out(main.head) }, sequential: true }];
});

const keepText = EditorState.changeFilter.of((tr) => {
  const h = tr.startState.field(hidden, false);
  return !h || !["input", "delete", "move"].some((what) => tr.isUserEvent(what)) || [h.from, h.to];
});

export const taskHead: Extension = [hidden, hint, keepOut, keepText];

/** Where the cursor starts in a text that is opened. */
export const startIn = (doc: string) => hiddenHead(doc)?.to ?? 0;
