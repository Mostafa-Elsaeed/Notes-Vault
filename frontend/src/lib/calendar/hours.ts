// The days of a week, or a single one, with their hours: which days they are, and where something is on them.

import { addDays, addMonths, isoDay } from "@/lib/days";
import type { CalendarEvent } from "./events";

export type Span = "month" | "week" | "day";

const HOUR = 60;
export const DAY = 24 * HOUR;
/** What has no end, and what is shorter, takes this much room, so that it can be read. */
const SHORTEST = 30;

export const stepBy = (d: Date, span: Span, n: number) => (span === "month" ? addMonths(d, n) : addDays(d, span === "week" ? 7 * n : n));

/** @param firstDay 0 for Sunday. */
export function daysOf(d: Date, span: "week" | "day", firstDay: number): Date[] {
  if (span === "day") return [d];
  const before = (d.getDay() - firstDay + 7) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(d, i - before));
}

/** "18:30" as minutes from midnight. */
export function minutesOf(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * HOUR + minutes;
}

/** From and to in minutes of the day. */
export interface Part {
  from: number;
  to: number;
}

export function partOfTime(time: string): Part {
  const from = Math.min(minutesOf(time), DAY - SHORTEST);
  return { from, to: from + SHORTEST };
}

/** What a day has of an event, or null when it is for the whole of it. */
export function partOfEvent({ start, end, allDay }: Pick<CalendarEvent, "start" | "end" | "allDay">, day: string): Part | null {
  if (allDay) return null;
  const minutes = (text: string, other: number) => {
    const date = new Date(text);
    return isoDay(date) === day ? date.getHours() * HOUR + date.getMinutes() : other;
  };
  const from = minutes(start, 0);
  const to = minutes(end, DAY);
  if (from === 0 && to === DAY) return null;
  const last = Math.min(from, DAY - SHORTEST);
  return { from: last, to: Math.max(to, last + SHORTEST) };
}

/** Things at the same time are beside each other. `lane` counts from 0, and `of` is how many share the room. */
export function besideEachOther<T extends Part>(parts: T[]): (T & { lane: number; of: number })[] {
  const placed: (T & { lane: number; of: number })[] = [];
  let group: typeof placed = [];
  let ends: number[] = [];
  const close = () => {
    for (const p of group) p.of = ends.length;
    group = [];
    ends = [];
  };
  for (const part of [...parts].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (ends.every((end) => end <= part.from)) close();
    const free = ends.findIndex((end) => end <= part.from);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = part.to;
    const next = { ...part, lane, of: 1 };
    group.push(next);
    placed.push(next);
  }
  close();
  return placed;
}
