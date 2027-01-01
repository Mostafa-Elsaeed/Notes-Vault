// Writing an event of a connected calendar: what its form holds, and what is sent for it.

import { addDays, dateOf, isoDay, pad } from "@/lib/days";
import type { CalendarEvent } from "./events";

export interface EventDraft {
  calendar: string;
  title: string;
  place: string;
  allDay: boolean;
  day: string;
  time: string;
  /** For whole days, the last one it is on. */
  lastDay: string;
  endTime: string;
}

export type EventTimes = Pick<CalendarEvent, "start" | "end" | "allDay">;
export type EventChange = Partial<EventTimes & Pick<EventDraft, "title" | "place">>;

const HOUR = 60 * 60 * 1000;
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (day: string, time: string) => new Date(`${day}T${time}`);
const utc = (d: Date) => d.toISOString().replace(/\.\d+/, "");

/** From the next full hour, for an hour. */
export function newDraft(day: string, calendar: string, now = new Date()): EventDraft {
  const start = at(day, `${pad(Math.min(now.getHours() + 1, 23))}:00`);
  const end = new Date(start.getTime() + HOUR);
  return { calendar, title: "", place: "", allDay: false, day, time: clock(start), lastDay: isoDay(end), endTime: clock(end) };
}

export function draftOf({ calendar, title, place, start, end, allDay }: CalendarEvent): EventDraft {
  const draft = { calendar, title, place: place ?? "", allDay };
  // The times are for when it gets one.
  if (allDay) return { ...draft, day: start, time: "09:00", lastDay: isoDay(addDays(dateOf(end), -1)), endTime: "10:00" };
  const [from, to] = [new Date(start), new Date(end)];
  return { ...draft, day: isoDay(from), time: clock(from), lastDay: isoDay(to), endTime: clock(to) };
}

/** The end moves with the start, so that it stays as long as it was. */
export function withStart(draft: EventDraft, change: Partial<Pick<EventDraft, "day" | "time">>): EventDraft {
  const next = { ...draft, ...change };
  const end = new Date(at(draft.lastDay, draft.endTime).getTime() + at(next.day, next.time).getTime() - at(draft.day, draft.time).getTime());
  return Number.isNaN(end.getTime()) ? next : { ...next, lastDay: isoDay(end), endTime: clock(end) };
}

/** Null when it would end before it starts. */
export function timesOf({ allDay, day, time, lastDay, endTime }: EventDraft): EventTimes | null {
  if (allDay) return lastDay < day ? null : { start: day, end: isoDay(addDays(dateOf(lastDay), 1)), allDay };
  const [from, to] = [at(day, time), at(lastDay, endTime)];
  return to >= from ? { start: utc(from), end: utc(to), allDay } : null;
}

/** Only what is different, so that nothing is undone that was changed elsewhere meanwhile. */
export function changesOf(event: CalendarEvent, draft: EventDraft): EventChange {
  const before = draftOf(event);
  const [was, now] = [timesOf(before), timesOf(draft)];
  return {
    ...(draft.title.trim() !== before.title && { title: draft.title.trim() }),
    ...(draft.place.trim() !== before.place && { place: draft.place.trim() }),
    ...(now && JSON.stringify(now) !== JSON.stringify(was) && now),
  };
}

/** The same time of day, some days later or earlier. */
export function movedBy({ start, end, allDay }: EventTimes, days: number): EventTimes {
  if (allDay) return { start: isoDay(addDays(dateOf(start), days)), end: isoDay(addDays(dateOf(end), days)), allDay };
  const move = (text: string) => {
    const date = new Date(text);
    date.setDate(date.getDate() + days);
    return utc(date);
  };
  return { start: move(start), end: move(end), allDay };
}

/** At another time of that day, and as long as it was. A whole day has no time to change. */
export function movedTo(event: EventTimes, days: number, time?: string): EventTimes {
  const moved = movedBy(event, days);
  if (event.allDay || !time) return moved;
  const start = at(isoDay(new Date(moved.start)), time);
  return { ...moved, start: utc(start), end: utc(new Date(start.getTime() + new Date(event.end).getTime() - new Date(event.start).getTime())) };
}

export const daysBetween = (from: string, to: string) => Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / (24 * HOUR));
