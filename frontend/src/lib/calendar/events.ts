// Events of calendars outside of Quanta, such as Google's, on the days of this device's time zone.

import { addDays, dateOf, isoDay } from "@/lib/days";

export interface CalendarEvent {
  calendar: string;
  title: string;
  /** A day, or a time: with "Z", or without a zone when it is the same everywhere. */
  start: string;
  /** Not in it any more. For whole days the day after the last. */
  end: string;
  allDay: boolean;
  place: string | null;
  link: string | null;
  /** At Google or Microsoft. Only for events of a connected account. */
  id?: string | null;
  canChange?: boolean;
  /** One of several. A change is only for this one. */
  isRepeating?: boolean;
  /** They get a message about a change. */
  hasGuests?: boolean;
}

/** An event on one of its days. */
export interface EventOnDay {
  event: CalendarEvent;
  /** When it begins, or ends, on this day. Null for the whole day. */
  time: string | null;
}

/** Nothing is longer than what is asked for at once. */
const MOST_DAYS = 100;

const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dateIn = (text: string, allDay: boolean) => (allDay ? dateOf(text) : new Date(text));

/** By day, the whole days first. An event of several days is on each of them that is between `from` and `to`. */
export function eventsByDay(events: CalendarEvent[], from: Date, to: Date): Map<string, EventOnDay[]> {
  const days = new Map<string, (EventOnDay & { order: number })[]>();
  for (const event of events) {
    const [start, end] = [dateIn(event.start, event.allDay), dateIn(event.end, event.allDay)];
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const startDay = isoDay(start);
    // Until midnight is not on the next day.
    const lastDay = isoDay(new Date(Math.max(start.getTime(), end.getTime() - 1)));
    let date = start < from ? from : start;
    for (let n = 0; n < MOST_DAYS && date < to && isoDay(date) <= lastDay; n++, date = addDays(date, 1)) {
      const day = isoDay(date);
      const [isFirst, isLast] = [day === startDay, day === lastDay];
      const time = event.allDay || (!isFirst && !isLast) ? null : isFirst ? clock(start) : `until ${clock(end)}`;
      const list = days.get(day) ?? [];
      list.push({ event, time, order: time === null || !isFirst ? 0 : start.getTime() });
      days.set(day, list);
    }
  }
  for (const list of days.values()) list.sort((a, b) => a.order - b.order || a.event.title.localeCompare(b.event.title));
  return new Map([...days].map(([day, list]) => [day, list.map(({ event, time }) => ({ event, time }))]));
}

/** "10:00 AM – 11:30 AM", or the days of an event that is longer. */
export function whenOf({ start: from, end: to, allDay }: CalendarEvent): string {
  const [start, end] = [dateIn(from, allDay), dateIn(to, allDay)];
  const day = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  if (allDay) {
    const last = addDays(end, -1);
    return last <= start ? "All day" : `${day(start)} – ${day(last)}`;
  }
  if (end <= start) return clock(start);
  return isoDay(start) === isoDay(end) ? `${clock(start)} – ${clock(end)}` : `${day(start)}, ${clock(start)} – ${day(end)}, ${clock(end)}`;
}

/** Where a press on an event leads: its page, or the video call that is written as its place. */
export const linkOf = ({ link, place }: Pick<CalendarEvent, "link" | "place">) => [link, place].find((text) => text && /^https?:\/\/\S+$/.test(text)) ?? null;

/** One of the colours of the app, as CSS. */
export const colorOf = (calendar?: { color: string }) => `var(--color-${calendar?.color ?? "blue"})`;
