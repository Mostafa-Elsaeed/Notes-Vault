// What the notes of a vault have on which day: dates in their properties, and tasks with a date.

import { listName } from "@/lib/tasks/lists";
import { dayOf } from "@/lib/properties";
import { isWhole, type TaskItem, tasksIn } from "@/lib/tasks/vault";
import type { CachedMetadata } from "@/lib/vault/metadata";
import { isSameOrInside, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

export interface Entry {
  kind: "note" | "task";
  path: string;
  title: string;
  /** The name of the property, or of the note that a task is in. */
  from: string;
  done?: boolean;
  /** Which task of the note, counted from 0. */
  task?: number;
}

/** These say when a note was written, and not what it is about. */
const ABOUT_THE_FILE = /^(?:created|updated|modified|changed|published|last[ _-]?(?:modified|updated)|date[ _-]?(?:created|modified|updated))(?:[ _-]?(?:at|on|date))?$/i;

type Dated = [day: string, entry: Entry];

/** The days in the properties of a note, and the name of the first property with each. */
export function datesOf(meta: CachedMetadata): Map<string, string> {
  const found = new Map<string, string>();
  for (const [name, value] of Object.entries(meta.frontmatter ?? {})) {
    if (ABOUT_THE_FILE.test(name)) continue;
    for (const day of (Array.isArray(value) ? value : [value]).map(dayOf)) if (day && !found.has(day)) found.set(day, name);
  }
  return found;
}

function entriesIn(path: string, meta: CachedMetadata, items: TaskItem[]): Dated[] {
  const title = stem(path);
  const found = [...datesOf(meta)].map(([day, from]): Dated => [day, { kind: "note", path, title, from }]);
  const tasks = items.flatMap((item): Dated[] => (item.task.due ? [[item.task.due, { kind: "task", path, title: item.title, from: isWhole(item) ? listName(item.list!) : title, done: item.done, task: isWhole(item) ? undefined : item.index }]] : []));
  return [...found, ...tasks];
}

// The metadata of a note is a new object whenever its text changes, so only changed notes are read again.
const known = new WeakMap<CachedMetadata, { path: string; entries: Dated[] }>();

/** By day. Locked folders are left out, as in the list of tags, and so is the folder with templates. */
export function entriesByDay(vault: Pick<VaultStore, "getMarkdownFiles" | "lockOf" | "getFileCache" | "cachedRead" | "getEntry">, templates: string | null = null): Map<string, Entry[]> {
  const days = new Map<string, Entry[]>();
  for (const { path } of vault.getMarkdownFiles()) {
    const meta = vault.getFileCache(path);
    if (!meta || vault.lockOf(path) !== null || (templates && isSameOrInside(path, templates))) continue;
    let own = known.get(meta);
    if (own?.path !== path) known.set(meta, (own = { path, entries: entriesIn(path, meta, tasksIn(vault, path, meta)) }));
    for (const [day, entry] of own.entries) {
      if (days.has(day)) days.get(day)!.push(entry);
      else days.set(day, [entry]);
    }
  }
  const rank = (e: Entry) => (e.kind === "note" ? 0 : e.done ? 2 : 1);
  for (const list of days.values()) list.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  return days;
}

export type Mark = "note" | "task" | "late" | "done" | "event";

/** The dots under a day, each kind once. */
export function marksOf(entries: Entry[], hasDailyNote: boolean, isPast: boolean, hasEvent = false): Mark[] {
  const marks = new Set<Mark>(hasDailyNote ? ["note"] : []);
  for (const e of entries) marks.add(e.kind === "note" ? "note" : e.done ? "done" : isPast ? "late" : "task");
  if (hasEvent) marks.add("event");
  // What is done only shows when nothing else does.
  if (marks.size > 1) marks.delete("done");
  return [...marks];
}
