// Habits are tasks that repeat, each with its own note in a list of the habits: see lists.ts. The note keeps the days on which it was done: see doneDays.ts.

import { addDays, isoDay } from "@/lib/days";
import { againOf } from "./early";
import { doneCounts, writeDoneDays } from "./doneDays";
import { changeNoteText, type NoteOf, openParts } from "./finish";
import { withDue } from "./format";
import { isHabitList } from "./lists";
import { parseQuick, type Quick } from "./quick";
import { dateOfMoment, firstDay, firstMoment, isByClock, lastDay, MORNING, nextDay, nextMoment, readRepeat, repeatLabel, WEEKDAYS } from "./repeat";
import type { NewTask, TaskItem } from "./vault";

export const isHabit = ({ index, list, task }: TaskItem) => index < 0 && isHabitList(list) && task.repeat !== null;
/** The tasks without the habits, and the habits. The parts in the note of a habit stay with it. */
export function apart(items: TaskItem[]): { tasks: TaskItem[]; habits: TaskItem[] } {
  const paths = new Set(items.filter(isHabit).map((item) => item.path));
  return { tasks: items.filter((item) => !paths.has(item.path)), habits: items.filter((item) => paths.has(item.path)) };
}
/** It is for today, or was missed, and is not done yet. */
export const isWaiting = ({ task }: Pick<TaskItem, "task">, now = new Date()) =>
  !!task.due && (task.repeat && isByClock(task.repeat) ? dateOfMoment(task.due, task.time ?? MORNING) <= now : task.due <= isoDay(now));

/** What comes back on the same day is done until its next time. */
export const isDoneToday = (item: Pick<TaskItem, "task">, { counts }: Pick<HabitDays, "counts">, now = new Date()) =>
  (counts.get(isoDay(now)) ?? 0) > 0 && !(isByClock(item.task.repeat!) && isWaiting(item, now));

export interface HabitDays {
  done: ReadonlySet<string>;
  /** How often on each day: more than once only for what comes back on the same day. */
  counts: ReadonlyMap<string, number>;
  /** How often it was done in a row, until now. */
  streak: number;
  best: number;
}

export function habitDays(source: string, repeat: string, now = new Date()): HabitDays {
  const today = isoDay(now);
  const counts = doneCounts(source);
  const days = [...counts.keys()].filter((day) => day <= today).sort();
  let run = 0;
  let best = 0;
  days.forEach((day, i) => {
    run = i > 0 && day <= lastDay(repeat, days[i - 1]) ? run + 1 : 1;
    best = Math.max(best, run);
  });
  // Today is not over: it only ends on the day after the last one.
  const isAlive = days.length > 0 && today <= lastDay(repeat, days.at(-1)!);
  return { done: new Set(days), counts, streak: isAlive ? run : 0, best };
}

/** The day it is for next. What was missed is not asked for again. */
function dueAfter(repeat: string, days: string[], now: Date): string {
  const today = isoDay(now);
  const last = days.filter((day) => day <= today).sort().at(-1);
  const next = last ? nextDay(repeat, last, last) : "";
  return next >= today ? next : firstDay(repeat, null, now);
}

/** Marks it as done on a day, or not. What comes back on the same day is counted: once more, or once less.
 *  @returns The text of its note, or null when it is no habit any more. */
export function changeHabitDay(source: string, of: NoteOf, day: string, isDone: boolean, now: Date): string | null {
  const counts = doneCounts(source);
  const isNow = day === isoDay(now);
  let isThere = false;
  const text = changeNoteText(source, of, (task) => {
    if (!task.repeat) return task;
    isThere = true;
    const byClock = isByClock(task.repeat);
    counts.set(day, byClock && isNow ? Math.max(0, (counts.get(day) ?? 0) + (isDone ? 1 : -1)) : Number(isDone));
    if (!byClock) return withDue(task, dueAfter(task.repeat, [...counts].flatMap(([d, n]) => (n ? [d] : [])), now));
    if (!isNow || !isDone) return task;
    const { due, time } = nextMoment(task.repeat, task, now);
    return { ...withDue(task, due), time };
  })?.text;
  if (!isThere || text === undefined) return null;
  return writeDoneDays(isDone && isNow ? openParts(text) : text, counts);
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

/** @param repeat For when nothing is said, like the time. */
export function habitOf(quick: Quick, repeat: string, chosenTime: string | null, now = new Date()): NewTask & { repeat: string } {
  const rule = quick.repeat ?? repeat;
  // A reminder that begins now does not say when the habit is for on other days.
  const isSaid = !againOf(quick.remind) || quick.repeat !== null || quick.marks.some((m) => m.kind === "time");
  const said = (isSaid ? quick.time : null) ?? chosenTime;
  // One for the whole day is for today, too, when its time is over.
  const { due, time } = isByClock(rule) ? firstMoment(rule, said, now) : { due: firstDay(rule, null, now), time: said };
  return { body: quick.title, repeat: rule, due, time, remind: quick.remind, priority: quick.priority, finished: null };
}

/** What was written, such as "Run every monday at 7am", or else the rule and the time that were chosen. Null without a name. */
export function newHabit(text: string, chosen: string | null, chosenTime: string | null, now = new Date()) {
  const quick = parseQuick(text, now);
  const repeat = quick.repeat ?? chosen;
  return quick.title && repeat ? habitOf(quick, repeat, chosenTime, now) : null;
}
