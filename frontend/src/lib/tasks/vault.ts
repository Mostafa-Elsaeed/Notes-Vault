// The tasks of all notes in a vault, and changing them where they are. Every note in the folder "Tasks" is a list.

import { isoDay } from "@/lib/days";
import { editNote } from "@/lib/vault/edit";
import type { CachedMetadata } from "@/lib/vault/metadata";
import { isSameOrInside, join, key, stem } from "@/lib/vault/paths";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { parseTask, plain, type Task, tagsOf, withoutTags, writeTask } from "./format";
import { appendTask, changeLine, cutTask, tasksOf } from "./lines";

export const TASKS_FOLDER = "Tasks";
export const INBOX = "Inbox";
export const listPath = (name: string) => join(TASKS_FOLDER, `${name}.md`);
export const isList = (path: string) => isSameOrInside(path, TASKS_FOLDER);

export interface TaskItem {
  path: string;
  /** Which task of the note, counted from 0. */
  index: number;
  parent: number | null;
  done: boolean;
  /** As it is in the note. */
  text: string;
  task: Task;
  title: string;
  tags: string[];
}

type Reading = Pick<VaultStore, "getMarkdownFiles" | "lockOf" | "getFileCache" | "cachedRead">;

// The metadata of a note is a new object whenever its text changes, so only changed notes are read again.
const known = new WeakMap<CachedMetadata, TaskItem[]>();

export function tasksIn(vault: Pick<VaultStore, "cachedRead">, path: string, meta: CachedMetadata): TaskItem[] {
  let items = known.get(meta);
  if (!items || (items.length && items[0].path !== path)) {
    items = tasksOf(vault.cachedRead(path) ?? "").map(({ done, text, parent }, index) => {
      const task = parseTask(text);
      return { path, index, parent, done, text, task, title: plain(withoutTags(task.body)) || plain(task.body) || stem(path), tags: tagsOf(task.body) };
    });
    known.set(meta, items);
  }
  return items;
}

/** Locked folders are left out, as in the list of tags. So are the folder with templates, and boxes without a text. */
export function allTasks(vault: Reading, templates: string | null = null): TaskItem[] {
  return vault.getMarkdownFiles().flatMap(({ path }) => {
    const meta = vault.getFileCache(path);
    return meta && vault.lockOf(path) === null && !(templates && isSameOrInside(path, templates)) ? tasksIn(vault, path, meta).filter((t) => t.text) : [];
  });
}

/** The names of the lists. There is always an inbox, which is made with its first task. */
export function listNames(vault: Pick<VaultStore, "getMarkdownFiles" | "lockOf">): string[] {
  const names = vault
    .getMarkdownFiles()
    .filter((f) => isList(f.path) && vault.lockOf(f.path) === null)
    .map((f) => f.path.slice(TASKS_FOLDER.length + 1, -3))
    .filter((name) => key(name) !== key(INBOX))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [INBOX, ...names];
}

export interface Groups {
  late: TaskItem[];
  today: TaskItem[];
  upcoming: TaskItem[];
  undated: TaskItem[];
  done: TaskItem[];
  /** Parts of a task that have no day of their own, by the task they belong to: see {@link idOf}. */
  parts: Map<string, TaskItem[]>;
}

export const idOf = (path: string, index: number) => `${path}\n${index}`;
const RANK = { high: 0, medium: 1, low: 3 };
const rankOf = (t: Task) => (t.priority ? RANK[t.priority] : 2);

export function groupTasks(items: TaskItem[], today: string): Groups {
  const groups: Groups = { late: [], today: [], upcoming: [], undated: [], done: [], parts: new Map() };
  const here = new Set(items.map((i) => idOf(i.path, i.index)));
  for (const item of items) {
    const { due } = item.task;
    const whole = item.parent === null ? null : idOf(item.path, item.parent);
    if (whole && !due && here.has(whole)) groups.parts.set(whole, [...(groups.parts.get(whole) ?? []), item]);
    else if (item.done) groups.done.push(item);
    else if (!due) groups.undated.push(item);
    else groups[due < today ? "late" : due === today ? "today" : "upcoming"].push(item);
  }
  const place = (a: TaskItem, b: TaskItem) => a.path.localeCompare(b.path, undefined, { numeric: true }) || a.index - b.index;
  const byDay = (a: TaskItem, b: TaskItem) =>
    a.task.due!.localeCompare(b.task.due!) || (a.task.time ?? "99").localeCompare(b.task.time ?? "99") || rankOf(a.task) - rankOf(b.task) || place(a, b);
  for (const name of ["late", "today", "upcoming"] as const) groups[name].sort(byDay);
  // The lists first: other notes can have long lists of boxes that nobody plans to do on a day.
  groups.undated.sort((a, b) => Number(isList(b.path)) - Number(isList(a.path)) || rankOf(a.task) - rankOf(b.task) || place(a, b));
  groups.done.sort((a, b) => (b.task.finished ?? "").localeCompare(a.task.finished ?? "") || place(a, b));
  return groups;
}

interface Where {
  vault: VaultStore;
  saves: SaveQueue;
}

/** Where a task is now: another device may have put lines above it. */
function find(source: string, item: TaskItem): number {
  const tasks = tasksOf(source);
  if (tasks[item.index]?.text === item.text) return item.index;
  const same = tasks.flatMap((t, i) => (t.text === item.text ? [i] : []));
  return same.sort((a, b) => Math.abs(a - item.index) - Math.abs(b - item.index))[0] ?? -1;
}

async function edit({ vault, saves }: Where, item: TaskItem, change: (source: string, index: number) => string | null) {
  const found = await editNote(vault, saves, item.path, (source) => {
    const index = find(source, item);
    return index < 0 ? null : change(source, index);
  });
  if (!found) throw new Error(`"${item.title}" is not in "${stem(item.path)}" any more, or was changed there.`);
}

export const changeTask = (where: Where, item: TaskItem, change: (task: Task) => Task) =>
  edit(where, item, (source, index) => changeLine(source, index, (t) => ({ done: t.done, text: writeTask(change(parseTask(t.text))) })));

/** Ticks it, with the day, or opens it again. */
export const setDone = (where: Where, item: TaskItem, done: boolean, now = new Date()) =>
  edit(where, item, (source, index) => changeLine(source, index, (t) => ({ done, text: writeTask({ ...parseTask(t.text), finished: done ? isoDay(now) : null }) })));

export const removeTask = (where: Where, item: TaskItem) => edit(where, item, (source, index) => cutTask(source, index)?.rest ?? null);

/** Adds a task to a list, which is made when it is not there. */
export async function addToList({ vault, saves }: Where, list: string, block: string) {
  const wanted = listPath(list);
  const path = vault.getMarkdownFiles().find((f) => key(f.path) === key(wanted))?.path ?? wanted;
  if (vault.lockOf(path) !== null) throw new Error(`"${path}" is in a locked folder, where the list of tasks cannot show it. Choose another list.`);
  if (vault.exists(path)) await editNote(vault, saves, path, (source) => appendTask(source, block));
  else await vault.create(path, appendTask("", block));
}

/** In the new list first: when something goes wrong, the task is there twice and not lost. */
export async function moveToList(where: Where, item: TaskItem, list: string) {
  const { vault, saves } = where;
  await saves.flush(item.path);
  const source = await vault.refresh(item.path);
  const cut = cutTask(source, find(source, item));
  if (!cut) throw new Error(`"${item.title}" is not in "${stem(item.path)}" any more, or was changed there.`);
  await addToList(where, list, cut.block);
  await removeTask(where, item);
}

/** A new task as a line of a note. */
export const taskBlock = (task: Pick<Task, "body" | "due" | "time" | "priority">) => `- [ ] ${writeTask({ inText: false, finished: null, other: [], block: null, ...task })}`;
