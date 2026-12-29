// What happens to a task that is done. One that repeats comes back on its next day.

import { dayLabel, isoDay } from "@/lib/days";
import { parseTask, type Task, withDue, writeTask } from "./format";
import { linkedNote } from "./listFile";
import { changeLine, cutTask, type Status, tasksOf, toggleTask } from "./lines";
import { keepDate, nextDay } from "./repeat";

/** With the day it was done, or without one. */
export const finishedOn = (task: Task, status: Status, now = new Date()): Task => ({ ...task, finished: status === "done" ? isoDay(now) : null });

export const comesBack = (task: Pick<Task, "repeat">, before: Status, status: Status) => task.repeat !== null && status === "done" && before !== "done";

/** @param task With the day it was done. */
export function again(task: Task): Task {
  const repeat = keepDate(task.repeat!, task.due);
  return { ...withDue(task, nextDay(repeat, task.due, task.finished ?? isoDay(new Date()))), repeat, finished: null };
}

/** Its parts are to be done again, too. A box with a link stands for a task of its own. */
export function openParts(source: string): string {
  return tasksOf(source).reduce((text, { status, text: was }, index) => {
    if (status === "todo" || linkedNote(was)) return text;
    return changeLine(text, index, () => ({ status: "todo", text: was.replace(/\s*✅\uFE0F?\s*\d{4}-\d{2}-\d{2}/u, "") }))!;
  }, source);
}

/** Changes a task in a line. When it comes back, the next one is put above the one that is done, as Obsidian's plugin does it. */
export function changeTaskLine(source: string, index: number, change: (task: Task) => Task, status?: Status): string | null {
  const was = tasksOf(source)[index];
  if (!was) return null;
  const task = change(parseTask(was.text));
  const next = status ?? was.status;
  if (!comesBack(task, was.status, next)) return changeLine(source, index, () => ({ status: next, text: writeTask(task) }));
  const block = openParts(changeLine(cutTask(source, index)!.block, 0, () => ({ status: "todo", text: writeTask(again(task)) }))!);
  // The one that is done does not come back a second time, and links lead to the one that is open.
  const lines = changeLine(source, index, () => ({ status: "done", text: writeTask({ ...task, repeat: null, block: null }) }))!.split("\n");
  const space = /^\s*/.exec(lines[was.line])![0];
  lines.splice(was.line, 0, ...block.split("\n").map((l) => (l ? space + l : l)));
  return lines.join("\n");
}

/** What to say when a task was ticked and is still there; null when it is only done. */
export function backAgain({ task, status }: { task: Task; status: Status }, to: Status, now = new Date()): string | null {
  return comesBack(task, status, to) ? `Done. It comes back: ${dayLabel(again(finishedOn(task, "done", now)).due!, now)}.` : null;
}

/** Ticks a box in the text of a note, or opens it again. */
export function tickLine(source: string, index: number, now = new Date()): string | null {
  const task = tasksOf(source)[index];
  return task && comesBack(parseTask(task.text), task.status, "done") ? changeTaskLine(source, index, (t) => finishedOn(t, "done", now), "done") : toggleTask(source, index);
}
