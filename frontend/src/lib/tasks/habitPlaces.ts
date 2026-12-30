// The parts of the page with the habits: the times of the day, areas by tag, and how well the last days went.

import { isoDay } from "@/lib/days";
import { key } from "@/lib/vault/paths";
import type { HabitDays } from "./habits";
import { isHabitList } from "./lists";
import { isByClock, isDayOf, lastDay } from "./repeat";
import type { TaskItem } from "./vault";

/** With the time that a new habit gets there, when no other one is said. */
export const TIMES = [
  { id: "morning", name: "Morning", time: "08:00" },
  { id: "afternoon", name: "Afternoon", time: "14:00" },
  { id: "evening", name: "Evening", time: "20:00" },
] as const;
export type DayTime = (typeof TIMES)[number]["id"];
export const ANY_TIME = "any";
export const ALL_HABITS = "all";

/** What comes back on the same day has no part of the day. */
export function timeOf(time: string | null, repeat: string | null): DayTime | typeof ANY_TIME {
  if (!time || (repeat && isByClock(repeat))) return ANY_TIME;
  return time < "12:00" ? "morning" : time < "17:00" ? "afternoon" : "evening";
}

/** @param place A time of the day, a routine (which is a list of habits), "#" with an area, or {@link ALL_HABITS}. */
export const isAt = ({ task, tags, list }: TaskItem, place: string) =>
  place === ALL_HABITS || (isHabitList(place) ? key(list!) === key(place) : place.startsWith("#") ? tags.some((t) => key(t) === key(place.slice(1))) : timeOf(task.time, task.repeat) === place);

/** Each tag once, as it is written first. */
export function areasOf(habits: TaskItem[]): string[] {
  const areas = new Map<string, string>();
  for (const tag of habits.flatMap((h) => h.tags)) if (!areas.has(key(tag))) areas.set(key(tag), tag);
  return [...areas.values()].sort((a, b) => a.localeCompare(b));
}

/** In the order of the day; those without a time come last. */
export const byTime = (a: TaskItem, b: TaskItem) => (a.task.time ?? "99").localeCompare(b.task.time ?? "99") || a.title.localeCompare(b.title);

export interface DayScore {
  done: number;
  /** How many there were to do. A habit counts from the first day it was done. */
  of: number;
}
export function scoreOf(habits: { repeat: string; days: Pick<HabitDays, "done"> }[], date: Date): DayScore {
  const day = isoDay(date);
  let done = 0;
  let missed = 0;
  for (const { repeat, days } of habits) {
    if (days.done.has(day)) done++;
    else if (isDayOf(repeat, date)) {
      const before = [...days.done].filter((d) => d < day).sort().at(-1);
      // "Every week" can wait until its last day.
      if (before && day >= lastDay(repeat, before)) missed++;
    }
  }
  return { done, of: done + missed };
}
/** From 0 for nothing to 3 for all of it. */
export const levelOf = ({ done, of }: DayScore) => (!done ? 0 : done === of ? 3 : done * 2 >= of ? 2 : 1);
