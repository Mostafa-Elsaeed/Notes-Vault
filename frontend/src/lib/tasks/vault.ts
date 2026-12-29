// The tasks of all notes in a vault, and changing them where they are. A note in the folder "Tasks" is a list, or a task itself: see note.ts.

import { isoDay } from "@/lib/days";
import { editNote } from "@/lib/vault/edit";
import type { CachedMetadata } from "@/lib/vault/metadata";
import { mergeTexts } from "@/lib/merge";
import { isSameOrInside, join, key, parentOf, stem } from "@/lib/vault/paths";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { parseTask, plain, type Task, tagsOf, withoutTags, writeTask } from "./format";
import { changeHead, detailsOf, headOf, nameFor, noteFor, taskOf, withDetails } from "./note";
import { addPart as addPartLine, appendTask, boxOf, changeLine, cutTask, type Status, tasksOf } from "./lines";

export const TASKS_FOLDER = "Tasks";
export const INBOX = "Inbox";
export const listPath = (name: string) => join(TASKS_FOLDER, `${name}.md`);
export const isList = (path: string) => isSameOrInside(path, TASKS_FOLDER);

export interface TaskItem {
  path: string;
  /** Which task of the note, counted from 0, or {@link WHOLE} for the note itself. */
  index: number;
  parent: number | null;
  status: Status;
  done: boolean;
  /** As it is in the note. */
  text: string;
  task: Task;
  title: string;
  tags: string[];
  /** The list it is in; null for one in another note. */
  list: string | null;
}

/** The index of a task that is a note of its own. */
export const WHOLE = -1;
export const isWhole = (item: Pick<TaskItem, "index">) => item.index === WHOLE;

type ReadingOne = Pick<VaultStore, "cachedRead" | "getEntry">;
type Reading = ReadingOne & Pick<VaultStore, "getMarkdownFiles" | "lockOf" | "getFileCache">;

// The metadata of a note is a new object whenever its text changes, so only changed notes are read again.
const known = new WeakMap<CachedMetadata, { path: string; items: TaskItem[] }>();

/** "Tomorrow" in a note is the day after it was written. */
const writtenAt = (vault: Pick<VaultStore, "getEntry">, path: string) => new Date(vault.getEntry(path)?.mtime ?? Date.now());

/** Notes in the folder itself are in the inbox, and those in a folder below it in the list with its name. */
const listOfNote = (path: string) => parentOf(path).slice(TASKS_FOLDER.length + 1) || INBOX;

export function tasksIn(vault: ReadingOne, path: string, meta: CachedMetadata): TaskItem[] {
  const before = known.get(meta);
  if (before?.path === path) return before.items;
  const source = vault.cachedRead(path) ?? "";
  const head = isList(path) ? headOf(source, writtenAt(vault, path)) : null;
  const list = head ? listOfNote(path) : isList(path) ? path.slice(TASKS_FOLDER.length + 1, -3) : null;
  const items = tasksOf(source).map(({ status, text, parent }, index): TaskItem => {
    const task = parseTask(text);
    const title = plain(withoutTags(task.body)) || plain(task.body) || stem(path);
    return { path, index, parent: parent ?? (head ? WHOLE : null), status, done: status === "done", text, task, title, tags: tagsOf(task.body), list };
  });
  if (head) items.unshift({ path, index: WHOLE, parent: null, status: head.status, done: head.status === "done", text: head.line, task: taskOf(stem(path), head), title: stem(path), tags: head.tags, list });
  known.set(meta, { path, items });
  return items;
}

/** Locked folders are left out, as in the list of tags. So are the folder with templates, and boxes without a text. */
export function allTasks(vault: Reading, templates: string | null = null): TaskItem[] {
  return vault.getMarkdownFiles().flatMap(({ path }) => {
    const meta = vault.getFileCache(path);
    return meta && vault.lockOf(path) === null && !(templates && isSameOrInside(path, templates)) ? tasksIn(vault, path, meta).filter((t) => t.text) : [];
  });
}

/** The names of the lists: of the notes that are one, and of the folders with notes that are tasks. There is always an inbox, which is made with its first task. */
export function listNames(vault: Reading): string[] {
  const names = new Map<string, string>();
  for (const { path } of vault.getMarkdownFiles()) {
    if (!isList(path) || vault.lockOf(path) !== null) continue;
    const meta = vault.getFileCache(path);
    const name = (meta && tasksIn(vault, path, meta)[0]?.list) ?? path.slice(TASKS_FOLDER.length + 1, -3);
    if (!names.has(key(name))) names.set(key(name), name);
  }
  names.delete(key(INBOX));
  return [INBOX, ...[...names.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))];
}

/** Parts of a task that have no day of their own, by the task they belong to: see {@link idOf}. */
type Parts = Map<string, TaskItem[]>;

export interface Groups {
  late: TaskItem[];
  today: TaskItem[];
  upcoming: TaskItem[];
  undated: TaskItem[];
  done: TaskItem[];
  parts: Parts;
}

export const idOf = (path: string, index: number) => `${path}\n${index}`;
const RANK = { high: 0, medium: 1, low: 3 };
const rankOf = (t: Task) => (t.priority ? RANK[t.priority] : 2);

/** Those that stand alone, and what is shown below them. */
export function wholeTasks(items: TaskItem[]): { whole: TaskItem[]; parts: Parts } {
  const here = new Set(items.map((i) => idOf(i.path, i.index)));
  const parts: Parts = new Map();
  const whole = items.filter((item) => {
    const above = item.parent === null || item.task.due ? null : idOf(item.path, item.parent);
    if (!above || !here.has(above)) return true;
    parts.set(above, [...(parts.get(above) ?? []), item]);
    return false;
  });
  return { whole, parts };
}

/** What is directly below a task. */
export const partsOf = (items: TaskItem[], { path, index }: TaskItem) => items.filter((i) => i.path === path && i.parent === index);

const byPlace = (a: TaskItem, b: TaskItem) => a.path.localeCompare(b.path, undefined, { numeric: true }) || a.index - b.index;
/** By day, time and priority; those without a day last. */
export const byDay = (a: TaskItem, b: TaskItem) =>
  (a.task.due ?? "9999").localeCompare(b.task.due ?? "9999") || (a.task.time ?? "99").localeCompare(b.task.time ?? "99") || rankOf(a.task) - rankOf(b.task) || byPlace(a, b);
export const byFinish = (a: TaskItem, b: TaskItem) => (b.task.finished ?? "").localeCompare(a.task.finished ?? "") || byPlace(a, b);

export function groupTasks(items: TaskItem[], today: string): Groups {
  const { whole, parts } = wholeTasks(items);
  const groups: Groups = { late: [], today: [], upcoming: [], undated: [], done: [], parts };
  for (const item of whole) {
    const { due } = item.task;
    if (item.done) groups.done.push(item);
    else if (!due) groups.undated.push(item);
    else groups[due < today ? "late" : due === today ? "today" : "upcoming"].push(item);
  }
  for (const name of ["late", "today", "upcoming"] as const) groups[name].sort(byDay);
  // The lists first: other notes can have long lists of boxes that nobody plans to do on a day.
  groups.undated.sort((a, b) => Number(b.list !== null) - Number(a.list !== null) || byDay(a, b));
  groups.done.sort(byFinish);
  return groups;
}

export interface Where {
  vault: VaultStore;
  saves: SaveQueue;
  /** Also moves the tabs in which a note is open. */
  renameTo?: (from: string, to: string) => Promise<boolean>;
}

/** Where a task is now: another device may have put lines above it. */
function find(source: string, item: TaskItem): number {
  const tasks = tasksOf(source);
  if (tasks[item.index]?.text === item.text) return item.index;
  const same = tasks.flatMap((t, i) => (t.text === item.text ? [i] : []));
  return same.sort((a, b) => Math.abs(a - item.index) - Math.abs(b - item.index))[0] ?? -1;
}

const gone = (item: TaskItem) => new Error(`"${item.title}" is not in "${stem(item.path)}" any more, or was changed there.`);

async function edit({ vault, saves }: Where, item: TaskItem, change: (source: string, index: number) => string | null) {
  const found = await editNote(vault, saves, item.path, (source) => {
    const index = find(source, item);
    return index < 0 ? null : change(source, index);
  });
  if (!found) throw gone(item);
}

/** @returns Its new path. */
async function moveNote({ vault, saves, renameTo }: Where, item: TaskItem, folder: string, name: string) {
  const to = vault.getAvailablePath(folder, name, "md");
  if (vault.lockOf(to) !== null) throw new Error(`"${folder}" is a locked folder, where the list of tasks cannot show it. Choose another list.`);
  await saves.flush(item.path);
  // It has said itself what went wrong.
  if (renameTo) return (await renameTo(item.path, to)) ? to : item.path;
  await vault.rename(item.path, to);
  return to;
}

/** The name of the note is the text of the task, so another text is another name. */
async function changeNote(where: Where, item: TaskItem, change: (task: Task) => Task, status?: Status) {
  const name = stem(item.path);
  let next = name;
  const { vault, saves, renameTo } = where;
  const found = await editNote(vault, saves, item.path, (source) =>
    changeHead(source, name, writtenAt(vault, item.path), (was, before) => {
      const task = change(was);
      next = nameFor(task.body);
      return { task, status: status ?? before };
    }),
  );
  if (!found) throw gone(item);
  return next === name ? item.path : moveNote({ vault, saves, renameTo }, item, parentOf(item.path), next);
}

/** @param status Leaves it as it is when it is not given. @returns The path of the note the task is in afterwards. */
export async function changeTask(where: Where, item: TaskItem, change: (task: Task) => Task, status?: Status): Promise<string> {
  if (isWhole(item)) return changeNote(where, item, change, status);
  await edit(where, item, (source, index) => changeLine(source, index, (t) => ({ status: status ?? t.status, text: writeTask(change(parseTask(t.text))) })));
  return item.path;
}

/** With the day it was done, or without one. */
export const finishedOn = (task: Task, status: Status, now = new Date()): Task => ({ ...task, finished: status === "done" ? isoDay(now) : null });

export const setStatus = (where: Where, item: TaskItem, status: Status, now = new Date()) => changeTask(where, item, (t) => finishedOn(t, status, now), status);

export const removeTask = (where: Where, item: TaskItem) =>
  isWhole(item) ? where.saves.flush(item.path).then(() => where.vault.delete(item.path)) : edit(where, item, (source, index) => cutTask(source, index)?.rest ?? null);

const lockedList = (path: string) => new Error(`"${path}" is in a locked folder, where the list of tasks cannot show it. Choose another list.`);

/** Adds a task to a list, which is made when it is not there. */
export async function addToList({ vault, saves }: Where, list: string, block: string) {
  const wanted = listPath(list);
  const path = vault.getMarkdownFiles().find((f) => key(f.path) === key(wanted))?.path ?? wanted;
  if (vault.lockOf(path) !== null) throw lockedList(path);
  if (vault.exists(path)) await editNote(vault, saves, path, (source) => appendTask(source, block));
  else await vault.create(path, appendTask("", block));
}

const folderOf = (list: string) => (key(list) === key(INBOX) ? TASKS_FOLDER : join(TASKS_FOLDER, list));

/** Adds a task as a note of its own. @returns Its path. */
export async function addAsNote({ vault }: Pick<Where, "vault">, list: string, { status = "todo", ...task }: NewTask, details = "") {
  const { name, text } = noteFor(task, status, details);
  const path = vault.getAvailablePath(folderOf(list), name, "md");
  if (vault.lockOf(path) !== null) throw lockedList(path);
  await vault.create(path, text);
  return path;
}

/** The block of a task as it is now. */
async function blockOf({ vault, saves }: Where, item: TaskItem) {
  await saves.flush(item.path);
  const source = await vault.refresh(item.path);
  const cut = cutTask(source, find(source, item));
  if (!cut) throw gone(item);
  return cut.block;
}

/** In the new list first: when something goes wrong, the task is there twice and not lost. @returns Where a note is now, and null for a line. */
export async function moveToList(where: Where, item: TaskItem, list: string) {
  if (isWhole(item)) return moveNote(where, item, folderOf(list), stem(item.path));
  await addToList(where, list, await blockOf(where, item));
  await removeTask(where, item);
  return null;
}

/** A list is a note, a folder with notes, or both. */
export async function renameList({ vault, saves, renameTo }: Where, list: string, name: string) {
  const moves = [
    [listPath(list), listPath(name)],
    [folderOf(list), folderOf(name)],
  ].filter(([from]) => vault.exists(from));
  const taken = moves.find(([, to]) => vault.exists(to) && key(list) !== key(name));
  if (taken) throw new Error(`There is a list "${name}" already.`);
  await saves.flush();
  for (const [from, to] of moves) if (renameTo) await renameTo(from, to);
    else await vault.rename(from, to);
}

/** Makes a note of a line, with what is below it as its details. A note that is no list keeps a link in its place. @returns The path of the new note. */
export async function makeNote(where: Where, item: TaskItem) {
  const [, ...below] = (await blockOf(where, item)).split("\n");
  const indent = Math.min(...below.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  const { task, status } = item;
  // A note has no place for the marks of other apps, so they are in the text.
  const details = [task.other.join(" "), below.map((l) => l.slice(indent)).join("\n")].filter((t) => t.trim()).join("\n\n");
  const path = await addAsNote(where, item.list ?? INBOX, { ...task, status }, details);
  if (item.list !== null) await removeTask(where, item);
  else await edit(where, item, (source, index) => cutTask(source, index, `- [[${where.vault.linkText(path, item.path)}]]${task.block ? ` ${task.block}` : ""}`)?.rest ?? null);
  return path;
}

/** Adds a part to a task: a box in its note, or a line below its line. */
export async function addPart(where: Where, item: TaskItem, text: string) {
  if (!isWhole(item)) return edit(where, item, (source, index) => addPartLine(source, index, text));
  await editNote(where.vault, where.saves, item.path, (source) => withDetails(source, appendTask(detailsOf(source), `- ${boxOf("todo")} ${text}`)));
}

/** What is written below the first line of a task's note. */
export const readDetails = async ({ vault, saves }: Where, path: string) => (await saves.flush(path), detailsOf(await vault.refresh(path)));

/** @param before What they were when they were shown: what another device wrote since then is kept. */
export const writeDetails = ({ vault, saves }: Where, path: string, before: string, after: string) =>
  editNote(vault, saves, path, (source) => withDetails(source, mergeTexts(before, after, detailsOf(source)), writtenAt(vault, path)));

export type NewTask = Pick<Task, "body" | "due" | "time" | "priority" | "remind" | "finished"> & { status?: Status };

/** A new task as a line of a note. */
export const taskBlock = ({ status = "todo", ...task }: NewTask) => `- ${boxOf(status)} ${writeTask({ inText: false, other: [], block: null, ...task })}`;
