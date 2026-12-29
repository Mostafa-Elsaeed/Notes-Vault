// Ticking a box while writing. A task that repeats gets its next one above it: see lib/tasks/finish.ts.

import type { EditorView } from "@codemirror/view";
import { isOn } from "@/lib/features";
import { editsBetween } from "@/lib/merge";
import { tickLine } from "@/lib/tasks/finish";
import { parseTask } from "@/lib/tasks/format";
import { tasksOf } from "@/lib/tasks/lines";

/** @returns False when it does not repeat, and is only to be ticked. */
export function tickRepeating(view: EditorView, pos: number): boolean {
  const { doc } = view.state;
  const line = doc.lineAt(pos);
  // Most tasks do not, and need no look at the whole note.
  if (!isOn("tasks") || !line.text.includes("🔁")) return false;
  const source = doc.toString();
  const tasks = tasksOf(source);
  const index = tasks.findIndex((t) => t.line === line.number - 1);
  if (index < 0 || tasks[index].status === "done" || parseTask(tasks[index].text).repeat === null) return false;
  view.dispatch({ changes: editsBetween(source, tickLine(source, index)!), userEvent: "input" });
  return true;
}
