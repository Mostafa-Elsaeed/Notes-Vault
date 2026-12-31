// What was missed: tasks whose time has passed, habits that were not done on their days, and reminders that came before a task that is still to come.

import { addDays, dateOf, isoDay } from "@/lib/days";
import { AT_ITS_TIME, againOf } from "./early";
import { apart, type HabitDays, isHabit } from "./habits";
import { reminderTime } from "./reminders";
import { dateOfMoment, isByClock, lastDay, MORNING } from "./repeat";
import type { TaskItem } from "./vault";

/** A habit that was missed longer ago is not asked for any more. */
const HABIT_DAYS = 7;

export interface Missed {
  kind: "task" | "habit" | "reminder";
  item: TaskItem;
  /** The days of a habit, the newest first. Of all others, the day that they are for. */
  days: string[];
  time: string | null;
  /** What is remembered when it is put away: one for each day. */
  keys: string[];
}

interface Options {
  now?: Date;
  daysOf: (item: TaskItem) => Pick<HabitDays, "done">;
  /** For a habit that is not always at the same time, such as a prayer. */
  timeOn?: (item: TaskItem, day: string) => string | null;
  /** The keys of those that were put away. */
  putAway?: readonly string[];
}

/** The next day that a habit is for, and always a later one. */
const dayAfter = (repeat: string, day: string) => {
  const next = lastDay(repeat, day);
  return next > day ? next : isoDay(addDays(dateOf(day), 1));
};

/** The days until today that a habit was for and was not done, the oldest first. One that was never done counts from the day it was first for. */
export function missedDays({ task }: Pick<TaskItem, "task">, done: ReadonlySet<string>, now: Date): string[] {
  const today = isoDay(now);
  const start = isoDay(addDays(now, -HABIT_DAYS));
  const all = [...done].sort();
  const base = all.filter((day) => day < start).at(-1) ?? all[0];
  let expected = base ? dayAfter(task.repeat!, base) : task.due;
  let at = base ?? "";
  const missed: string[] = [];
  while (expected && expected <= today) {
    const until = expected;
    const next = all.find((day) => day > at && day <= until);
    if (!next && expected >= start) missed.push(expected);
    at = next ?? expected;
    expected = dayAfter(task.repeat!, at);
  }
  return missed;
}

/** @returns The newest first. */
export function missedIn(items: TaskItem[], { now = new Date(), daysOf, timeOn = () => null, putAway = [] }: Options): Missed[] {
  const today = isoDay(now);
  const gone = new Set(putAway);
  const { tasks, habits } = apart(items);
  const found: Missed[] = [];
  const add = (kind: Missed["kind"], item: TaskItem, days: string[], time: string | null) => {
    // The number of a line changes when another one is written above it.
    const name = `${kind[0]}|${item.path}|${item.index < 0 ? "" : item.title}`;
    const left = days.map((day) => ({ day, key: `${name}|${day}${kind === "habit" || !time ? "" : ` ${time}`}` })).filter((d) => !gone.has(d.key));
    if (left.length) found.push({ kind, item, days: left.map((d) => d.day), time, keys: left.map((d) => d.key) });
  };

  for (const item of tasks) {
    const { due, time, remind } = item.task;
    if (item.done || !due) continue;
    if (due < today || (due === today && time && dateOfMoment(due, time) <= now)) add("task", item, [due], time);
    else if (remind !== null && remind !== AT_ITS_TIME && !againOf(remind) && reminderTime(item.task)! <= now) add("reminder", item, [due], time);
  }
  for (const item of habits.filter(isHabit)) {
    const time = timeOn(item, today) ?? item.task.time;
    // Today is not over: only when its time has passed. What comes back on the same day has no such time.
    const isOver = !!time && !isByClock(item.task.repeat!) && dateOfMoment(today, time) <= now;
    add("habit", item, missedDays(item, daysOf(item).done, now).filter((day) => day < today || isOver).reverse(), time);
  }
  const when = ({ days, time }: Missed) => `${days[0]} ${time ?? MORNING}`;
  return found.sort((a, b) => when(b).localeCompare(when(a)) || a.item.title.localeCompare(b.item.title));
}

/** Forgets those that are done or moved since then. @param all What there would be if nothing had been put away. */
export function withPutAway(was: readonly string[], more: string[], all: Missed[]): string[] {
  const still = new Set(all.flatMap((m) => m.keys));
  return [...new Set([...was, ...more])].filter((key) => still.has(key));
}
