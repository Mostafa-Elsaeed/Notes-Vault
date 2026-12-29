// "Tomorrow" in the first line of a task's note becomes a date when the line is finished, so that it is still right on the next day.

import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { partsOf, pinDay } from "@/lib/tasks/note";

const headIn = (view: EditorView) => {
  const { before, line } = partsOf(view.state.doc.toString());
  return { from: before.length, to: before.length + line.length, line };
};

/** @param on Whether the open note can be a task. */
export const taskDays = (on: () => boolean): Extension =>
  ViewPlugin.fromClass(
    class {
      /** When the line was typed in last; null when there is nothing to do. */
      typed: Date | null = null;

      constructor(readonly view: EditorView) {}

      update(u: ViewUpdate) {
        if (u.docChanged && on() && u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete"))) {
          const { from, to } = headIn(this.view);
          u.changes.iterChangedRanges((_a, _b, start, end) => {
            if (start <= to && end >= from) this.typed = new Date();
          });
        }
        if (!this.typed || !(u.selectionSet || u.focusChanged || u.docChanged)) return;
        // The view cannot be changed while it is updated.
        setTimeout(() => this.finish());
      }

      finish() {
        if (!this.typed || !this.view.dom.isConnected) return;
        const { from, to, line } = headIn(this.view);
        const { head } = this.view.state.selection.main;
        if (this.view.hasFocus && head >= from && head <= to) return;
        const pinned = pinDay(line, this.typed);
        this.typed = null;
        if (pinned) this.view.dispatch({ changes: { from, to, insert: pinned } });
      }
    },
  );
