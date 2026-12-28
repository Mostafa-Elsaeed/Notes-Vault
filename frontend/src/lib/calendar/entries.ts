// What the notes of a vault have on which day: dates in their properties, and tasks with a date.

import { dayOf } from "@/lib/supertags/properties";
import { tasksOf } from "@/lib/tasks";
import type { CachedMetadata } from "@/lib/vault/metadata";
import { stem } from "@/lib/vault/paths";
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

const DAY = String.raw`(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)`;
const DUE = new RegExp(String.raw`[[(]?(?:📅|⏳|\bdue::?)\uFE0F?\s*${DAY}[\])]?`, "iu");
/** When it was made, begun, done or given up, in the way of Obsidian's Tasks plugin; and dates in addresses. */
const NOT_DUE = new RegExp(String.raw`(?:➕|🛫|✅|❌)\uFE0F?\s*${DAY}|https?://\S+`, "gu");

/** The day a task is for: the one marked as due, or else the first one in its text. */
export function dueDay(text: string): string | null {
  const rest = text.replace(NOT_DUE, " ");
  return (DUE.exec(rest) ?? new RegExp(DAY, "u").exec(rest))?.[1] ?? null;
}

/** The text of a task without the marks of Markdown. */
export const plainTask = (text: string) =>
  text
    .replace(NOT_DUE, (m) => (m.startsWith("http") ? m : " "))
    .replace(DUE, " ")
    .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|~~|==|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

type Dated = [day: string, entry: Entry];

function entriesIn(path: string, meta: CachedMetadata, text: string): Dated[] {
  const title = stem(path);
  const found = new Map<string, Entry>();
  for (const [from, value] of Object.entries(meta.frontmatter ?? {})) {
    if (ABOUT_THE_FILE.test(from)) continue;
    for (const day of (Array.isArray(value) ? value : [value]).map(dayOf)) if (day && !found.has(day)) found.set(day, { kind: "note", path, title, from });
  }
  const tasks = tasksOf(text).flatMap((t, task): Dated[] => {
    const day = dueDay(t.text);
    return day ? [[day, { kind: "task", path, title: plainTask(t.text) || title, from: title, done: t.done, task }]] : [];
  });
  return [...found, ...tasks];
}

// The metadata of a note is a new object whenever its text changes, so only changed notes are read again.
const known = new WeakMap<CachedMetadata, { path: string; entries: Dated[] }>();

/** By day. Locked folders are left out, as in the list of tags. */
export function entriesByDay(vault: Pick<VaultStore, "getMarkdownFiles" | "lockOf" | "getFileCache" | "cachedRead">): Map<string, Entry[]> {
  const days = new Map<string, Entry[]>();
  for (const { path } of vault.getMarkdownFiles()) {
    const meta = vault.getFileCache(path);
    if (!meta || vault.lockOf(path) !== null) continue;
    let own = known.get(meta);
    if (own?.path !== path) known.set(meta, (own = { path, entries: entriesIn(path, meta, vault.cachedRead(path) ?? "") }));
    for (const [day, entry] of own.entries) {
      if (days.has(day)) days.get(day)!.push(entry);
      else days.set(day, [entry]);
    }
  }
  const rank = (e: Entry) => (e.kind === "note" ? 0 : e.done ? 2 : 1);
  for (const list of days.values()) list.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  return days;
}

export type Mark = "note" | "task" | "late" | "done";

/** The dots under a day, each kind once. */
export function marksOf(entries: Entry[], hasDailyNote: boolean, isPast: boolean): Mark[] {
  const marks = new Set<Mark>(hasDailyNote ? ["note"] : []);
  for (const e of entries) marks.add(e.kind === "note" ? "note" : e.done ? "done" : isPast ? "late" : "task");
  // What is done only shows when nothing else does.
  if (marks.size > 1) marks.delete("done");
  return [...marks];
}
