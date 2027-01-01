// The five prayers as habits. Each is a note like that of any habit, and its property "prayer" says which one it is, so it can have
// another name or routine. The time in it is that of its next day: it is written again as the days get longer or shorter.

import { isoDay } from "@/lib/days";
import { isHabit } from "@/lib/tasks/habits";
import { habitList } from "@/lib/tasks/lists";
import { changeTaskSettings, parseTaskSettings, TASK_SETTINGS } from "@/lib/tasks/settings";
import { addAsNote, changeTask, type TaskItem, type Where, wholeNotes } from "@/lib/tasks/vault";
import { setProperty } from "@/lib/properties";
import { editNote } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { METHODS, type MethodId, type Prayer, PRAYERS, prayerTimes, type Rules } from "./times";

export const PRAYER_NAMES: Record<Prayer, string> = { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };
/** How else people call them, for those who had them as habits before. */
const OTHER_NAMES: Record<Prayer, string> = { fajr: "الفجر subh fajer", dhuhr: "الظهر zuhr duhr dhuhur thuhr", asr: "العصر", maghrib: "المغرب magrib", isha: "العشاء ishaa esha" };
const ROUTINE = habitList("Prayers");
/** More is a mistake, and not a mosque that waits a little. */
export const MOST_ADJUST = 60;
/** Minutes before a prayer: at first, and at most, so that it still comes after the prayer before it. */
export const USUAL_EARLY = 10;
export const MOST_EARLY = 60;

export interface PrayerChoices extends Rules {
  on: boolean;
  country: string;
  city: string;
  /** How many minutes before each prayer there is a reminder, too; 0 for none. */
  early: number;
}

const isBetween = (value: unknown, most: number): value is number => typeof value === "number" && Math.abs(value) <= most;
const isZone = (zone: unknown): zone is string => {
  try {
    return typeof zone === "string" && !!new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    return false;
  }
};

/** What the vault has chosen; null when nothing was, or what is written cannot be used. */
export function readPrayers(text: string): PrayerChoices | null {
  const { on, country, city, lat, lng, zone, method, hanafi, adjust, early } = (parseTaskSettings(text).prayers ?? {}) as Record<string, unknown>;
  if (!isBetween(lat, 90) || !isBetween(lng, 180) || !isZone(zone) || !Object.hasOwn(METHODS, String(method))) return null;
  const minutes = PRAYERS.flatMap((p) => {
    const n = (adjust as Record<string, unknown> | undefined)?.[p];
    return isBetween(n, MOST_ADJUST) && n ? [[p, Math.round(n)]] : [];
  });
  return { on: on === true, country: String(country ?? ""), city: String(city ?? ""), lat, lng, zone, method: method as MethodId, hanafi: hanafi === true, adjust: Object.fromEntries(minutes), early: isBetween(early, MOST_EARLY) && early >= 0 ? Math.round(early) : USUAL_EARLY };
}
export const changePrayers = (vault: VaultStore, prayers: PrayerChoices) => changeTaskSettings(vault, (was) => ({ ...was, prayers }));

/** Null while they are off. */
export const prayersOf = (vault: Pick<VaultStore, "cachedRead">) => {
  const chosen = readPrayers(vault.cachedRead(TASK_SETTINGS) ?? "{}");
  return chosen?.on ? chosen : null;
};

export function prayerOf(vault: Pick<VaultStore, "getFileCache">, { path }: Pick<TaskItem, "path">): Prayer | null {
  const written = vault.getFileCache(path)?.frontmatter?.prayer;
  return PRAYERS.find((p) => p === written) ?? null;
}

/** The time of a habit on a day, for reminders. Null for what is no prayer: it has the same time on all days. */
export function timeOnDays(vault: Pick<VaultStore, "getFileCache" | "cachedRead">): (item: TaskItem, day: string) => string | null {
  const chosen = prayersOf(vault);
  const days = new Map<string, Record<Prayer, string>>();
  return (item, day) => {
    const prayer = chosen && isHabit(item) ? prayerOf(vault, item) : null;
    if (!prayer) return null;
    if (!days.has(day)) days.set(day, prayerTimes(day, chosen!));
    return days.get(day)![prayer];
  };
}

const isCalled = (prayer: Prayer, { title }: TaskItem) => [prayer, ...OTHER_NAMES[prayer].split(" ")].includes(title.trim().toLowerCase().replace(/^صلاة /, ""));

/** Adds those that are not there. One that the user had already becomes the prayer, with all its days. One after the other: they are written into the same list. @returns How many were added. */
export async function addPrayers(where: Where, choices: PrayerChoices, now = new Date()): Promise<number> {
  const { vault } = where;
  const today = isoDay(now);
  const times = prayerTimes(today, choices);
  const habits = wholeNotes(vault).filter(isHabit);
  const there = new Set(habits.map((item) => prayerOf(vault, item)));
  let added = 0;
  for (const prayer of PRAYERS.filter((p) => !there.has(p))) {
    const own = habits.find((item) => prayerOf(vault, item) === null && isCalled(prayer, item));
    if (own) {
      await editNote(vault, where.saves, own.path, (text) => setProperty(text, "prayer", prayer));
      continue;
    }
    const task = { body: PRAYER_NAMES[prayer], repeat: "every day", due: today, time: times[prayer], remind: null, priority: null, finished: null };
    await addAsNote(where, ROUTINE, task, "", `---\nprayer: ${prayer}\n---\n`);
    added++;
  }
  await keepPrayerTimes(where, now);
  return added;
}

/** Writes the times of the day into the prayers. Every device may do it: they all find the same. */
export async function keepPrayerTimes(where: Where, now = new Date()) {
  const { vault } = where;
  const timeOn = timeOnDays(vault);
  const today = isoDay(now);
  for (const item of wholeNotes(vault)) {
    const { due, time } = item.task;
    const right = timeOn(item, due && due > today ? due : today);
    if (right && right !== time) await changeTask(where, item, (task) => ({ ...task, time: right }));
  }
}
