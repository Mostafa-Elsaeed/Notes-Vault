// The tasks of all notes in a vault, and changing them where they are. In the folder for tasks, a note is a list, or a task itself: see note.ts.
// The file of a list also shows the tasks that are notes: see listFile.ts.

import { moveIcons } from "@/lib/folderIcons";
import { editNote } from "@/lib/vault/edit";
import type { CachedMetadata } from "@/lib/vault/metadata";
import { mergeTexts } from "@/lib/merge";
import { isSameOrInside, key, parentOf, stem } from "@/lib/vault/paths";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { again, changeNoteText, changeTaskLine, comesBack, finishedOn } from "./finish";
import { parseTask, plain, type Task, tagsOf, withoutTags, writeTask } from "./format";
import { changeHead, detailsOf, headOf, noteFor, taskOf, withDetails } from "./note";
import { linkedNote, linkTo, type Listed, syncList } from "./listFile";
import { changeHabitDay } from "./habits";
import { folderOf, habitList, INBOX, isHabitList, isList, listFile, listLabel, listName, listOfFile, listOfNote, listPath, type ReadingOne } from "./lists";
import { type TaskFolders, taskFolders } from "./settings";
import { takeFields } from "./fields";
import { addPart as addPartLine, appendTask, boxOf, cutTask, isOwnStatus, type Status, tasksOf } from "./lines";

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
/** What says where it is: its list, or its note. */
export const placeOf = ({ list, path }: Pick<TaskItem, "list" | "path">) => (list === null ? stem(path) : listLabel(list));
export const isWhole = (item: Pick<TaskItem, "index">) => item.index === WHOLE;

type Reading = ReadingOne & Pick<VaultStore, "getMarkdownFiles" | "lockOf" | "getFileCache">;

// The metadata of a note is a new object whenever its text changes, so only changed notes are read again.
const known = new WeakMap<CachedMetadata, { path: string; folders: TaskFolders; items: TaskItem[] }>();

/** "Tomorrow" in a note is the day after it was written. */
export const writtenAt = (vault: Pick<VaultStore, "getEntry">, path: string) => new Date(vault.getEntry(path)?.mtime ?? Date.now());

export function tasksIn(vault: ReadingOne, path: string, meta: CachedMetadata): TaskItem[] {
  const before = known.get(meta);
  const folders = taskFolders(vault);
  if (before?.path === path && before.folders === folders) return before.items;
  const source = vault.cachedRead(path) ?? "";
  const head = isList(vault, path) ? headOf(source, writtenAt(vault, path)) : null;
  const list = head ? listOfNote(vault, path) : listOfFile(vault, path);
  const items = tasksOf(source).map(({ status, text, parent }, index): TaskItem => {
    const task = parseTask(text);
    const title = plain(withoutTags(task.body)) || plain(task.body) || stem(path);
    return { path, index, parent: parent ?? (head ? WHOLE : null), status, done: status === "done", text, task, title, tags: tagsOf(task.body), list };
  });
  if (head) items.unshift({ path, index: WHOLE, parent: null, status: head.status, done: head.status === "done", text: head.line, task: taskOf(stem(path), head), title: stem(path), tags: head.tags, list });
  known.set(meta, { path, folders, items });
  return items;
}

/** Locked folders are left out, as in the list of tags. So are the folder with templates, and boxes without a text. */
export function allTasks(vault: Reading, templates: string | null = null): TaskItem[] {
  const all = vault.getMarkdownFiles().flatMap(({ path }) => {
    const meta = vault.getFileCache(path);
    return meta && vault.lockOf(path) === null && !(templates && isSameOrInside(path, templates)) ? tasksIn(vault, path, meta).filter((t) => t.text) : [];
  });
  // A line that only shows a note is not another task. Just after its list got another name, it still has the old path.
  const inList = (list: string, path: string) => `${key(list)}\n${key(stem(path))}`;
  const notes = new Set(all.filter(isWhole).flatMap((t) => [key(t.path), inList(t.list!, t.path)]));
  return all.filter((t) => {
    const note = isWhole(t) ? null : linkedNote(t.text);
    return !note || !(notes.has(key(note)) || (t.list !== null && notes.has(inList(t.list, note))));
  });
}

/** The notes beside the lists with lines that show tasks, such as the plan of a project. Each with the paths of these tasks. */
export function otherNotes(vault: Reading): { path: string; shows: string[] }[] {
  return vault.getMarkdownFiles().flatMap(({ path }) => {
    const meta = isList(vault, path) || vault.lockOf(path) !== null ? undefined : vault.getFileCache(path);
    const shows = meta ? tasksIn(vault, path, meta).flatMap((t) => linkedNote(t.text) ?? []).filter((p) => isList(vault, p)) : [];
    return shows.length ? [{ path, shows }] : [];
  });
}

/** The tasks that are notes. */
export const wholeNotes = (vault: Reading): TaskItem[] =>
  vault.getMarkdownFiles().flatMap(({ path }) => {
    const meta = isList(vault, path) && vault.lockOf(path) === null ? vault.getFileCache(path) : undefined;
    return meta ? tasksIn(vault, path, meta).filter(isWhole) : [];
  });

/** The lists of the tasks, or those of the habits: the notes that are one, and the folders with notes that are tasks. There is always an inbox, which is made with its first task. */
export function listNames(vault: Reading, ofHabits = false): string[] {
  const names = new Map<string, string>();
  const inbox = ofHabits ? habitList(INBOX) : INBOX;
  for (const { path } of vault.getMarkdownFiles()) {
    if (!isList(vault, path) || vault.lockOf(path) !== null) continue;
    const meta = vault.getFileCache(path);
    const name = (meta && tasksIn(vault, path, meta)[0]?.list) ?? listOfFile(vault, path)!;
    if (isHabitList(name) === ofHabits && !names.has(key(name))) names.set(key(name), name);
  }
  names.delete(key(inbox));
  return [inbox, ...[...names.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))];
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

/**
 * Writes the line of a note in the file of its list, and those that show it in other notes. When that fails, the keeper does it later: the note itself is right already.
 * @param before The path it had until now, or that of a deleted one.
 */
async function showInList({ vault, saves }: Where, now: string | null, before?: string) {
  const meta = now ? vault.getFileCache(now) : undefined;
  const item = now && meta ? tasksIn(vault, now, meta).find(isWhole) : undefined;
  const write = async (list: string, notes: Listed[], isGone?: (path: string) => boolean) => {
    const { path, isThere } = listFile(vault, list);
    if (vault.lockOf(path) !== null || (!isThere && !notes.length)) return;
    if (!isThere) return void (await vault.create(path, syncList("", notes)));
    await editNote(vault, saves, path, (source) => {
      const next = syncList(source, notes, isGone);
      return next === source ? null : next;
    });
  };
  try {
    const last = before && listOfNote(vault, before);
    if (item) await write(item.list!, [{ path: item.path, status: item.status, before }]);
    const isIt = (path: string) => key(path) === key(before ?? now!);
    for (const { path, shows } of otherNotes(vault)) {
      if (!shows.some(isIt)) continue;
      await editNote(vault, saves, path, (source) => {
        const next = syncList(source, item ? [{ path: item.path, status: item.status, before }] : [], item ? undefined : isIt, true);
        return next === source ? null : next;
      });
    }
    if (last && (!item || key(last) !== key(item.list!))) await write(last, [], (path) => key(path) === key(before));
  } catch (error) {
    console.warn("The list could not be written yet", error);
  }
}

/** The note says in which list it is. A line of words does not. */
export async function writeListIn({ vault, saves }: Where, path: string) {
  const list = listOfNote(vault, path)!;
  const write = (source: string) => {
    const next = changeHead(source, stem(path), writtenAt(vault, path), (task, status) => ({ task, status }), list);
    return next === source ? null : next;
  };
  if (write(vault.cachedRead(path) ?? "") !== null) await editNote(vault, saves, path, write);
}

/** @returns Its new path. */
async function moveNote(where: Where, item: TaskItem, folder: string, name: string) {
  const { vault, saves, renameTo } = where;
  const to = vault.getAvailablePath(folder, name, "md");
  if (vault.lockOf(to) !== null) throw new Error(`"${folder}" is a locked folder, where the list of tasks cannot show it. Choose another list.`);
  await saves.flush(item.path);
  // It has said itself what went wrong.
  if (!renameTo) await vault.rename(item.path, to);
  else if (!(await renameTo(item.path, to))) return item.path;
  await writeListIn(where, to);
  await showInList(where, to, item.path);
  return to;
}

/** The name of the note is the text of the task, so another text is another name. */
async function changeNote(where: Where, item: TaskItem, change: (task: Task) => Task, status: Status | undefined, now: Date) {
  const name = stem(item.path);
  let next = name;
  const { vault, saves } = where;
  const found = await editNote(vault, saves, item.path, (source) => {
    const changed = changeNoteText(source, { name, now: writtenAt(vault, item.path), list: item.list! }, change, status, now);
    next = changed?.name ?? name;
    return changed && changed.text;
  });
  if (!found) throw gone(item);
  if (next !== name) return moveNote(where, item, parentOf(item.path), next);
  if (status && status !== item.status) await showInList(where, item.path);
  return item.path;
}

/** Marks a habit as done on a day, or not. */
export async function setHabitDay({ vault, saves }: Where, item: TaskItem, day: string, isDone: boolean, now = new Date()) {
  const found = await editNote(vault, saves, item.path, (source) => changeHabitDay(source, { name: stem(item.path), now: writtenAt(vault, item.path), list: item.list! }, day, isDone, now));
  if (!found) throw gone(item);
}

/** Only a note has a place for a status of the vault itself. The line of a list becomes one; a part of a task or a box in another note does not. */
export const canHaveOwnStatus = (item: TaskItem) => isWhole(item) || (item.list !== null && item.parent === null);

/** @param status Leaves it as it is when it is not given. @returns The path of the note the task is in afterwards. */
export async function changeTask(where: Where, item: TaskItem, change: (task: Task) => Task, status?: Status, now = new Date()): Promise<string> {
  if (isWhole(item)) return changeNote(where, item, change, status, now);
  if (status && isOwnStatus(status)) {
    if (!canHaveOwnStatus(item)) throw new Error(`"${item.title}" is a box in a note, which can only be to do, doing or done.`);
    return makeNote(where, { ...item, task: change(item.task), status });
  }
  await edit(where, item, (source, index) => changeTaskLine(source, index, change, status, now));
  return item.path;
}

export const setStatus = (where: Where, item: TaskItem, status: Status, now = new Date()) => changeTask(where, item, (t) => finishedOn(t, status, now), status, now);

export async function removeTask(where: Where, item: TaskItem) {
  if (!isWhole(item)) return edit(where, item, (source, index) => cutTask(source, index)?.rest ?? null);
  await where.saves.flush(item.path);
  await where.vault.delete(item.path);
  await showInList(where, null, item.path);
}

const lockedList = (path: string) => new Error(`"${path}" is in a locked folder, where the list of tasks cannot show it. Choose another list.`);

/** Adds a task to a list, which is made when it is not there. */
export async function addToList({ vault, saves }: Where, list: string, block: string) {
  const { path } = listFile(vault, list);
  if (vault.lockOf(path) !== null) throw lockedList(path);
  if (vault.exists(path)) await editNote(vault, saves, path, (source) => appendTask(source, block));
  else await vault.create(path, appendTask("", block));
}

/** Adds a task as a note of its own. @param top The properties of the note. @returns Its path. */
export async function addAsNote(where: Where, list: string, { status = "todo", ...task }: NewTask, details = "", top = "") {
  const { vault } = where;
  const { name, text } = noteFor(task, status, details, list);
  const path = vault.getAvailablePath(folderOf(vault, list), name, "md");
  if (vault.lockOf(path) !== null) throw lockedList(path);
  await vault.create(path, top + text);
  await showInList(where, path);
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
  if (isWhole(item)) return moveNote(where, item, folderOf(where.vault, list), stem(item.path));
  await addToList(where, list, await blockOf(where, item));
  await removeTask(where, item);
  return null;
}

/** Changes a task and its place at once. Only what was changed is written: a task keeps the way it was written by hand. */
export async function saveTask(where: Where, item: TaskItem, to: { task: Task; status?: Status; list?: string }, now = new Date()) {
  const { status = item.status, list = item.list } = to;
  const task = status === item.status ? to.task : finishedOn(to.task, status, now);
  const isChanged = status !== item.status || JSON.stringify(task) !== JSON.stringify(item.task);
  const path = isChanged ? await changeTask(where, item, () => task, status, now) : item.path;
  if (list !== null && list !== item.list) await moveToList(where, { ...item, path, text: isChanged ? writeTask(comesBack(task, item.status, status) ? again(task, now) : task) : item.text }, list);
}

/** A list is a note, a folder with notes, or both. */
export async function renameList({ vault, saves, renameTo }: Where, list: string, name: string) {
  const moves = [
    [listPath(vault, list), listPath(vault, name)],
    [folderOf(vault, list), folderOf(vault, name)],
  ].filter(([from]) => vault.exists(from));
  const taken = moves.find(([, to]) => vault.exists(to) && key(list) !== key(name));
  if (taken) throw new Error(`There is a list "${listName(name)}" already.`);
  await saves.flush();
  for (const [from, to] of moves) if (renameTo) await renameTo(from, to);
    else await vault.rename(from, to);
  // A list can have an icon before it has a folder.
  await moveIcons(vault, folderOf(vault, list), folderOf(vault, name));
}

/**
 * Makes a note of a line, with what is below it as its details. A note that is no list keeps a box with a link in its place.
 * @returns The path of the new note.
 */
export async function makeNote(where: Where, item: TaskItem, list = item.list ?? INBOX) {
  const [, ...below] = (await blockOf(where, item)).split("\n");
  const indent = Math.min(...below.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  // A status that was written into the line: see symbols.ts.
  const { values, rest } = takeFields(item.task.body, ["status"]);
  const task = { ...item.task, body: rest.replace(/\s+/g, " ").trim() };
  const status = values.status ?? item.status;
  // A note has no place for the marks of other apps, so they are in the text.
  const details = [task.other.join(" "), below.map((l) => l.slice(indent)).join("\n")].filter((t) => t.trim()).join("\n\n");
  const path = await addAsNote(where, list, { ...task, status }, details);
  if (item.list !== null) await removeTask(where, item);
  else await edit(where, item, (source, index) => cutTask(source, index, `- ${boxOf(status)} ${linkTo(path)}${task.block ? ` ${task.block}` : ""}`)?.rest ?? null);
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

export type NewTask = Pick<Task, "body" | "due" | "time" | "priority" | "remind" | "repeat" | "finished"> & { status?: Status };

export const withStatus = (vault: Reading, status: Status) => wholeNotes(vault).filter((item) => key(item.status) === key(status));

/** All tasks with one status get another one: it has another name, or is gone. */
export async function replaceStatus(where: Where, from: Status, to: Status) {
  for (const item of withStatus(where.vault, from)) if (item.status !== to) await setStatus(where, item, to);
}
