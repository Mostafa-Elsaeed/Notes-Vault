// Habits are tasks that repeat, each with its own note in the list "Habits". The note keeps the days on which it was done: see doneDays.ts.

import { addDays, isoDay } from "@/lib/days";
import { key } from "@/lib/vault/paths";
import { doneDays, writeDoneDays } from "./doneDays";
import { changeNoteText, type NoteOf, openParts } from "./finish";
import { withDue } from "./format";
import { parseQuick } from "./quick";
import { firstDay, lastDay, nextDay, readRepeat, repeatLabel, WEEKDAYS } from "./repeat";
import type { NewTask, TaskItem } from "./vault";

export const HABIT_LIST = "Habits";

export const isHabit = ({ index, list, task }: TaskItem) => index < 0 && list !== null && key(list) === key(HABIT_LIST) && task.repeat !== null;
/** It is for today, or was missed, and is not done yet. */
export const isWaiting = ({ task }: Pick<TaskItem, "task">, now = new Date()) => !!task.due && task.due <= isoDay(now);

export interface HabitDays {
  done: ReadonlySet<string>;
  /** How often it was done in a row, until now. */
  streak: number;
  best: number;
}

export function habitDays(source: string, repeat: string, now = new Date()): HabitDays {
  const today = isoDay(now);
  const days = [...new Set(doneDays(source))].filter((day) => day <= today).sort();
  let run = 0;
  let best = 0;
  days.forEach((day, i) => {
    run = i > 0 && day <= lastDay(repeat, days[i - 1]) ? run + 1 : 1;
    best = Math.max(best, run);
  });
  // Today is not over: it only ends on the day after the last one.
  const isAlive = days.length > 0 && today <= lastDay(repeat, days.at(-1)!);
  return { done: new Set(days), streak: isAlive ? run : 0, best };
}

/** The day it is for next. What was missed is not asked for again. */
function dueAfter(repeat: string, days: string[], now: Date): string {
  const today = isoDay(now);
  const last = days.filter((day) => day <= today).sort().at(-1);
  const next = last ? nextDay(repeat, last, last) : "";
  return next >= today ? next : firstDay(repeat, null, now);
}

/** @returns The text of its note, or null when it is no habit any more. */
export function changeHabitDay(source: string, of: NoteOf, day: string, isDone: boolean, now: Date): string | null {
  const days = [...doneDays(source).filter((d) => d !== day), ...(isDone ? [day] : [])];
  let isThere = false;
  const text = changeNoteText(source, of, (task) => {
    if (!task.repeat) return task;
    isThere = true;
    return withDue(task, dueAfter(task.repeat, days, now));
  })?.text;
  if (!isThere || text === undefined) return null;
  return writeDoneDays(isDone && day === isoDay(now) ? openParts(text) : text, days);
}

/** The days from the Monday, or another first day, some weeks ago until the end of this week. */
export function lastWeeks(weeks: number, firstWeekday: number, now = new Date()): Date[] {
  const start = addDays(now, -((now.getDay() - firstWeekday + 7) % 7) - 7 * (weeks - 1));
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** @param weekdays From 0 for Sunday. @returns Null for none. */
export function repeatOn(weekdays: number[]): string | null {
  if (weekdays.length === 7) return "every day";
  if (weekdays.length === 5 && !weekdays.includes(0) && !weekdays.includes(6)) return "every weekday";
  return weekdays.length ? readRepeat(`every ${weekdays.map((d) => WEEKDAYS[d]).join(", ")}`) : null;
}

/** Short enough for a phone: "Mon, Thu" and not "Every week on Monday, Thursday". */
export const habitLabel = (repeat: string) => repeatLabel(repeat).replace(/^Every week on (.*?)( when done)?$/, (_, days: string, whenDone = "") => days.replace(/(\p{L}{3})\p{L}+/gu, "$1") + whenDone);

/** What was written, such as "Run every monday at 7am", or the days and the time that were chosen. Null without a name. */
export function newHabit(text: string, weekdays: number[], time: string | null, now = new Date()): NewTask | null {
  const quick = parseQuick(text, now);
  const repeat = quick.repeat ?? repeatOn(weekdays);
  if (!quick.title || !repeat) return null;
  return { body: quick.title, repeat, due: firstDay(repeat, null, now), time: quick.time ?? time, remind: quick.remind, priority: quick.priority, finished: null };
}
