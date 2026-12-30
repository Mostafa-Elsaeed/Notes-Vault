// Writes the time that was worked into the note of the task.

import { isoDay } from "@/lib/days";
import { finishedOn } from "@/lib/tasks/finish";
import { isHabit } from "@/lib/tasks/habits";
import { addSpent } from "@/lib/tasks/spent";
import { changeTask, isWhole, setHabitDay, type TaskItem, type Where } from "@/lib/tasks/vault";
import type { FocusTask, Worked } from "./timer";

export const focusTaskOf = ({ path, index, text, title }: TaskItem): FocusTask => ({ path, index, text, title });

/** The task as it is now: it can have another line, another text or another note since the timer was started. Null when that is not sure. */
export function findTask(items: TaskItem[], was: FocusTask): TaskItem | null {
  const here = items.filter((i) => i.path === was.path && isWhole(i) === isWhole(was));
  const byDistance = (found: TaskItem[]) => found.sort((a, b) => Math.abs(a.index - was.index) - Math.abs(b.index - was.index))[0];
  const sameName = (all: TaskItem[]) => all.filter((i) => i.title === was.title);
  const inNote = isWhole(was) ? here[0] : (byDistance(here.filter((i) => i.text === was.text)) ?? byDistance(sameName(here)));
  if (inNote) return inNote;
  const elsewhere = sameName(items);
  return elsewhere.length === 1 ? elsewhere[0] : null;
}

export async function writeWork(where: Where, item: TaskItem, { minutes, isDone }: Pick<Worked, "minutes" | "isDone">, now = new Date()) {
  const finishes = isDone && !item.done;
  // A habit can be done today already, and must not be moved on once more.
  if (isHabit(item)) {
    if (minutes) await changeTask(where, item, (t) => addSpent(t, minutes));
    if (finishes) await setHabitDay(where, item, isoDay(now), true, now);
    return;
  }
  await changeTask(where, item, (t) => (finishes ? finishedOn(addSpent(t, minutes), "done", now) : addSpent(t, minutes)), finishes ? "done" : undefined, now);
}
