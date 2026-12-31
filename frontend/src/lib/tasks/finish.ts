// What happens to a task that is done. One that repeats comes back on its next day.

import { showTime } from "@/lib/clock";
import { dayLabel, isoDay } from "@/lib/days";
import { parseTask, type Task, withDue, writeTask } from "./format";
import { doneCounts, withDoneDay } from "./doneDays";
import { linkedNote } from "./listFile";
import { changeLine, cutTask, type Status, tasksOf, toggleTask } from "./lines";
import { changeHead, headOf, nameFor, withLine, writeHead } from "./note";
import { isByClock, keepDate, nextMoment } from "./repeat";

/** With the day it was done, or without one. */
export const finishedOn = (task: Task, status: Status, now = new Date()): Task => ({ ...task, finished: status === "done" ? isoDay(now) : null });

export const comesBack = (task: Pick<Task, "repeat">, before: Status, status: Status) => task.repeat !== null && status === "done" && before !== "done";

/** @param task With the day it was done. */
export function again(task: Task, now = new Date()): Task {
  const repeat = keepDate(task.repeat!, task.due);
  const { due, time } = nextMoment(repeat, task, now, task.finished ?? undefined);
  return { ...withDue(task, due), time, repeat, finished: null };
}

/** Its parts are to be done again, too. A box with a link stands for a task of its own. */
export function openParts(source: string): string {
  return tasksOf(source).reduce((text, { status, text: was }, index) => {
    if (status === "todo" || linkedNote(was)) return text;
    return changeLine(text, index, () => ({ status: "todo", text: parseTask(was).finished ? writeTask({ ...parseTask(was), finished: null }) : was }))!;
  }, source);
}

/** Changes a task in a line. When it comes back, the next one is put above the one that is done, as Obsidian's plugin does it. */
export function changeTaskLine(source: string, index: number, change: (task: Task) => Task, status?: Status, now = new Date()): string | null {
  const was = tasksOf(source)[index];
  if (!was) return null;
  const task = change(parseTask(was.text));
  const next = status ?? was.status;
  if (!comesBack(task, was.status, next)) return changeLine(source, index, () => ({ status: next, text: writeTask(task) }));
  // The time was spent on the one that is done.
  const block = openParts(changeLine(cutTask(source, index)!.block, 0, () => ({ status: "todo", text: writeTask({ ...again(task, now), spent: undefined }) }))!);
  // The one that is done does not come back a second time, and links lead to the one that is open.
  const lines = changeLine(source, index, () => ({ status: "done", text: writeTask({ ...task, repeat: null, block: null }) }))!.split("\n");
  const space = /^\s*/.exec(lines[was.line])![0];
  lines.splice(was.line, 0, ...block.split("\n").map((l) => (l ? space + l : l)));
  return lines.join("\n");
}

/** What to say when a task was ticked and is still there; null when it is only done. */
export function backAgain({ task, status }: { task: Task; status: Status }, to: Status, now = new Date()): string | null {
  if (!comesBack(task, status, to)) return null;
  const next = again(finishedOn(task, "done", now), now);
  return `Done. It comes back: ${dayLabel(next.due!, now)}${isByClock(task.repeat!) ? `, ${showTime(next.time!)}` : ""}.`;
}

/** Ticks a box in the text of a note, or opens it again. */
export function tickLine(source: string, index: number, now = new Date()): string | null {
  const task = tasksOf(source)[index];
  return task && comesBack(parseTask(task.text), task.status, "done") ? changeTaskLine(source, index, (t) => finishedOn(t, "done", now), "done", now) : toggleTask(source, index);
}

export interface NoteOf {
  /** The name of the note, which is the text of the task. */
  name: string;
  /** What "tomorrow" is counted from. */
  now: Date;
  /** Where the note is. */
  list?: string;
  /** Its status until now, when the text has the new one already. */
  was?: Status;
}

/** Changes the task that a note is. @param at When it is done, if it is. @returns The text and the name it has then, or null when it is no task any more. */
export function changeNoteText(source: string, { name, now, list, was }: NoteOf, change: (task: Task) => Task, status?: Status, at = new Date()): { text: string; name: string } | null {
  let next = name;
  let done: Task | null = null;
  const changed = changeHead(
    source,
    name,
    now,
    (task, written) => {
      const changedTask = change(task);
      const to = status ?? written;
      next = nameFor(changedTask.body);
      if (!comesBack(changedTask, was ?? written, to)) return { task: changedTask, status: to };
      done = changedTask;
      return { task: again(changedTask, at), status: "todo" };
    },
    list,
  );
  if (changed === null) return null;
  return { text: done ? countDone(openParts(changed), done) : changed, name: next };
}

/** Once a day, unless it comes back on the same day. */
function countDone(source: string, { repeat, finished }: Task) {
  if (!finished) return source;
  return withDoneDay(source, finished, isByClock(repeat!) ? (doneCounts(source).get(finished) ?? 0) + 1 : 1);
}

/** After its first line was written by hand: words become fields, and what was set to done is done. Null when it is no task. */
export function settleNote(source: string, of: NoteOf): string | null {
  const isDone = of.was !== undefined && of.was !== "done" && headOf(source, of.now)?.status === "done";
  const text = changeNoteText(source, of, (t) => (isDone && !t.finished ? finishedOn(t, "done", of.now) : t))?.text;
  const head = text === undefined ? null : headOf(text, of.now);
  return head && withLine(text!, writeHead({ ...head, list: of.list ?? head.list }));
}
