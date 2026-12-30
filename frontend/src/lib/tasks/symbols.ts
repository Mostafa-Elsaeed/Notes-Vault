// The symbols of the entry field in the line of any note: "- [ ] Call Omar @tomorrow 5pm ^10m !high ~Home". When the line is
// finished, they get the form that they have in all notes: "!Priority:High, @Date:30/12/2027". Words without a symbol are left alone there: it is a text.

import { parseTask, type Task, writeTask } from "./format";
import { writeField } from "./fields";
import { isOwnStatus, type Status, tasksOf } from "./lines";
import { parseQuick } from "./quick";

/** The task in a line of a note, and where its text starts in that line. Null outside of tasks, also in code. */
export function taskAtLine(source: string, line: number): { index: number; text: string; from: number } | null {
  const index = tasksOf(source).findIndex((t) => t.line === line);
  if (index < 0) return null;
  const whole = source.split("\n")[line];
  const from = whole.indexOf("]") + 1 + (/^\s*/.exec(whole.slice(whole.indexOf("]") + 1))![0].length);
  return { index, text: whole.slice(from).trimEnd(), from };
}

/** The text with marks for its symbols, and the list after "~". Null when there is no symbol. @param now When it was written. */
export function convertSymbols(text: string, now: Date): { text: string; list: string | null; status: Status | null } | null {
  const quick = parseQuick(text, now, { symbolsOnly: true });
  const has = (kind: string) => quick.marks.some((m) => m.kind === kind);
  if (!quick.title || !["day", "time", "remind", "repeat", "priority", "status", "list"].some(has)) return null;
  // The box of a line has no place for a status of the vault itself, so it stays in the text.
  const own = quick.status && isOwnStatus(quick.status) ? writeField("status", quick.status) : null;
  const was = parseTask(own ? `${quick.title} ${own}` : quick.title);
  // With only a time, the day that is there already stays.
  const due = has("day") || !was.due ? quick.due : null;
  const { list } = quick;
  const status = own ? null : quick.status;
  const task: Task = {
    ...was,
    ...(due && { due, inText: false }),
    time: quick.time ?? was.time,
    remind: quick.remind ?? was.remind,
    repeat: quick.repeat ?? was.repeat,
    priority: quick.priority ?? was.priority,
  };
  const written = writeTask(task);
  return written === text && !list && !status ? null : { text: written, list, status };
}
