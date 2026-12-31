// The calendars that a user has elsewhere, and their events of the months that are looked at. The server reads them; here they are only kept while the app is open.

import { useEffect, useMemo } from "react";
import { api, type OtherCalendar } from "@/lib/api";
import { addDays, isoDay } from "@/lib/days";
import { isOn, useFeature } from "@/lib/features";
import { createStore } from "@/lib/store";
import { type CalendarEvent, eventsByDay, type EventOnDay } from "./events";

interface Month {
  events: CalendarEvent[];
  problems: Record<string, string>;
  loadedAt: number;
}

const FRESH_MS = 5 * 60 * 1000;
/** The page of a month shows days of the one before and after, too. */
const AROUND = 14;

const calendars = createStore<OtherCalendar[] | null>(null);
const months = createStore<Record<string, Month>>({});
/** What is being loaded, so that two views of a month ask once. */
const loading = new Map<string, Promise<void>>();
/** Another number after each change in the settings. */
let changes = 0;

const rangeOf = (month: Date) => ({ from: addDays(new Date(month.getFullYear(), month.getMonth(), 1), -AROUND), to: addDays(new Date(month.getFullYear(), month.getMonth() + 1, 1), AROUND) });

async function loadCalendars() {
  calendars.set(await api.calendars.list());
}

function loadMonth(name: string, from: Date, to: Date) {
  const already = loading.get(name);
  if (already) return already;
  const before = changes;
  const work = (async () => {
    if (!calendars.get()) await loadCalendars();
    const found = calendars.get()!.some((c) => c.isOn) ? await api.calendars.events(isoDay(from), isoDay(to)) : { events: [], problems: {} };
    // Otherwise something changed meanwhile, and this is old.
    if (before === changes) months.set({ ...months.get(), [name]: { ...found, loadedAt: Date.now() } });
  })().finally(() => before === changes && loading.delete(name));
  loading.set(name, work);
  return work;
}

/** Changes a calendar, and shows everything anew. */
export async function changeCalendars(work: () => Promise<unknown>) {
  await work();
  try {
    await loadCalendars();
  } finally {
    // Only now: a view that is open loads its month again at once, and has to know the new list for that.
    changes++;
    loading.clear();
    months.set({});
  }
}

/** Changes an event at its provider. It looks changed at once, and is read again then, also when it did not work.
 *  @param after How it looks then, or null when it is gone. */
export async function changeEvent(work: () => Promise<unknown>, event?: CalendarEvent, after?: CalendarEvent | null) {
  const isSame = (e: CalendarEvent) => e.id === event!.id && e.calendar === event!.calendar;
  const now = after ? [after] : [];
  if (event && after !== undefined) months.set(Object.fromEntries(Object.entries(months.get()).map(([name, m]) => [name, { ...m, events: m.events.flatMap((e) => (isSame(e) ? now : [e])) }])));
  try {
    await work();
  } finally {
    changes++;
    loading.clear();
    months.set(Object.fromEntries(Object.entries(months.get()).map(([name, m]) => [name, { ...m, loadedAt: 0 }])));
  }
}

const isOwn = (c: OtherCalendar) => c.canChange && c.isOn;
export const hasOwnCalendars = () => isOn("calendars") && (calendars.get() ?? []).some(isOwn);

/** Those where events can be added. */
export function useOwnCalendars() {
  const on = useFeature("calendars");
  const list = calendars.use();
  return useMemo(() => (on ? (list ?? []).filter(isOwn) : []), [on, list]);
}

/** The list of the calendars, null until it is known. */
export function useCalendars() {
  const on = useFeature("calendars");
  const list = calendars.use();
  useEffect(() => {
    if (on) void loadCalendars().catch(() => {});
  }, [on]);
  return on ? list : null;
}

const NONE: Month = { events: [], problems: {}, loadedAt: 0 };

/** The events on the days around a month. Without a network, those that were there before. */
export function useOtherEvents(shown: Date): { days: Map<string, EventOnDay[]>; problems: Record<string, string>; calendars: OtherCalendar[] | null } {
  const on = useFeature("calendars");
  const name = isoDay(shown).slice(0, 7);
  const month = months.use()[name];
  const list = calendars.use();
  const isOld = !month?.loadedAt;
  useEffect(() => {
    if (!on) return;
    const look = () => {
      if (document.hidden || Date.now() - (months.get()[name]?.loadedAt ?? 0) < FRESH_MS) return;
      const { from, to } = rangeOf(new Date(`${name}-01T00:00`));
      void loadMonth(name, from, to).catch(() => {});
    };
    look();
    const timer = setInterval(look, FRESH_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [on, name, isOld]);

  const { events, problems } = month ?? NONE;
  const days = useMemo(() => {
    const { from, to } = rangeOf(new Date(`${name}-01T00:00`));
    return eventsByDay(events, from, to);
  }, [events, name]);
  return { days: on ? days : new Map(), problems: on ? problems : {}, calendars: on ? list : null };
}
