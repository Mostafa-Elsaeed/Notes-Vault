// What the page with the tasks can show: some days, a list, a tag, or what is done.

import { addDays, dayLabel, isoDay } from "@/lib/days";
import { key } from "@/lib/vault/paths";
import type { Preset } from "./board";
import { isHabitList, listName } from "./lists";
import { byDay, byFinish, groupTasks, idOf, type TaskItem, wholeTasks } from "./vault";

// Not names of lists: those cannot have a slash at the start. A tag has its "#".
export const ALL = "/all";
export const TODAY = "/today";
export const WEEK = "/week";
export const DONE = "/done";

export interface Place {
  id: string;
  name: string;
  /** An emoji that its name starts with. */
  emoji?: string;
  /** How many open tasks are there. */
  open: number;
}
export interface Places {
  days: Place[];
  lists: Place[];
  tags: Place[];
  done: Place;
}

const EMOJI = /^(\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*)\s*(?=\S)/u;
/** A list called "🏠 Home" has the house as its icon. */
export function emojiOf(name: string): { emoji?: string; name: string } {
  const m = EMOJI.exec(name);
  return m ? { emoji: m[1], name: name.slice(m[0].length) } : { name };
}

const isTag = (place: string) => place.startsWith("#");
const hasTag = (item: TaskItem, tag: string) => item.tags.some((t) => key(t) === key(tag) || key(t).startsWith(`${key(tag)}/`));

function belongs(item: TaskItem, place: string, now: Date): boolean {
  const today = isoDay(now);
  const { due, finished } = item.task;
  if (place === ALL) return true;
  if (place === DONE) return item.done;
  if (place === TODAY) return item.done ? finished === today : !!due && due <= today;
  if (place === WEEK) return !item.done && !!due && due <= isoDay(addDays(now, 6));
  if (isTag(place)) return hasTag(item, place.slice(1));
  return item.list !== null && key(item.list) === key(place);
}

/** The tasks of a place, and the parts of each. */
export function tasksAt(items: TaskItem[], place: string, now = new Date()): TaskItem[] {
  // A part comes after the task it belongs to.
  const here = new Set<string>();
  return items.filter((item) => {
    const isPart = item.parent !== null && !item.task.due && here.has(idOf(item.path, item.parent));
    if (!isPart && !belongs(item, place, now)) return false;
    here.add(idOf(item.path, item.index));
    return true;
  });
}

export function placesOf(items: TaskItem[], lists: string[], now = new Date()): Places {
  const open = items.filter((i) => !i.done);
  const place = (id: string, name: string): Place => ({ id, name, open: open.filter((i) => belongs(i, id, now)).length });
  const tags = new Map<string, string>();
  for (const tag of open.flatMap((i) => i.tags)) if (!tags.has(key(tag))) tags.set(key(tag), tag);
  // Lists of habits are only here while habits have no page, beside lists of tasks with the same names.
  const named = lists.map((list) => ({ ...place(list, ""), ...(isHabitList(list) ? { name: `Habits: ${listName(list)}` } : emojiOf(list)) }));
  return {
    days: [place(ALL, "All tasks"), place(TODAY, "Today"), place(WEEK, "Next 7 days")],
    lists: named,
    tags: [...tags.values()].sort((a, b) => a.localeCompare(b)).map((tag) => place(`#${tag}`, `#${tag}`)),
    done: { id: DONE, name: "Done", open: 0 },
  };
}

/** A list or a tag can be gone, or be in another vault. */
export const placeIn = ({ days, lists, tags, done }: Places, wanted: string) => [...days, ...lists, ...tags, done].find((p) => key(p.id) === key(wanted))?.id ?? ALL;

/** What a new task gets when it is written at a place, so that it is seen there. */
export function presetOf(place: string, now = new Date()): Preset {
  if (place === TODAY) return { day: isoDay(now) };
  if (isTag(place)) return { tag: place.slice(1) };
  return place.startsWith("/") ? {} : { list: place };
}

export interface Group {
  title: string;
  items: TaskItem[];
  /** Tasks that repeat and were done on this day. They are open again, so they cannot be ticked here. */
  again?: TaskItem[];
  isLate?: boolean;
  /** Only its title is shown at first. */
  closed?: boolean;
}

/** How long ago tasks that repeat are still listed as done: a daily one would fill the page. */
const DAYS_BACK = 30;

/** What was done, by day, the last first. @param daysOf The days on which a task that repeats was done. */
export function doneGroups(items: TaskItem[], repeating: TaskItem[], daysOf: (item: TaskItem) => string[], now = new Date()): Group[] {
  const first = isoDay(addDays(now, -DAYS_BACK));
  const days = new Map<string, Required<Pick<Group, "items" | "again">>>();
  const at = (day: string) => days.get(day) ?? days.set(day, { items: [], again: [] }).get(day)!;
  for (const item of wholeTasks(items).whole.sort(byFinish)) at(item.task.finished ?? "").items.push(item);
  for (const item of repeating) for (const day of daysOf(item)) if (day >= first) at(day).again.push(item);
  return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([day, of]) => ({ title: day ? dayLabel(day, now) : "Before", ...of }));
}

/** The headings of the list at a place that is not {@link DONE}. */
export function groupsAt(items: TaskItem[], place: string, now = new Date()): Group[] {
  const today = isoDay(now);
  const { late, today: dueToday, upcoming, undated, done } = groupTasks(items, today);
  const days = new Map<string, TaskItem[]>();
  // A week is looked at day by day.
  for (const item of upcoming.sort(byDay)) {
    const title = place === WEEK ? dayLabel(item.task.due!, now) : "Upcoming";
    days.set(title, [...(days.get(title) ?? []), item]);
  }
  return [
    { title: "Late", items: late, isLate: true },
    { title: "Today", items: dueToday },
    ...[...days].map(([title, of]) => ({ title, items: of })),
    { title: "No day", items: undated },
    { title: "Done", items: done, closed: true },
  ].filter((g) => g.items.length);
}

/** The same task after a change, also when lines were put above it. */
export function follow(items: TaskItem[], was: TaskItem): TaskItem | null {
  const there = items.filter((i) => i.path === was.path);
  const at = there.find((i) => i.index === was.index);
  if (at && (at.text === was.text || at.index < 0)) return at;
  const same = there.filter((i) => i.text === was.text && i.index >= 0 && was.index >= 0);
  return same.sort((a, b) => Math.abs(a.index - was.index) - Math.abs(b.index - was.index))[0] ?? at ?? null;
}

