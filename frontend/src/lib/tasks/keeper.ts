// Keeps the files of the lists and the notes of the tasks the same, whoever changed them: this app, another device or another editor.

import { editNote, readSettings } from "@/lib/vault/edit";
import { key, stem } from "@/lib/vault/paths";
import { isoDay } from "@/lib/days";
import { isOn } from "@/lib/features";
import { doneDays } from "./doneDays";
import { describeAgain } from "./description";
import { isWaiting } from "./habits";
import { inBox, type Status, tasksOf } from "./lines";
import { noteOfLine, syncList } from "./listFile";
import { TASK_SETTINGS } from "./settings";
import { listFile } from "./lists";
import { moveOldHabits } from "./oldHabits";
import { otherNotes, setStatus, type TaskItem, type Where, wholeNotes, writeListIn } from "./vault";

export class ListKeeper {
  /** The status that a note and its line had when they were the same. */
  private same = new Map<string, Status>();
  private lists = new Map<string, string>();
  private running: Promise<void> = Promise.resolve();

  constructor(private where: Where) {}

  run(): Promise<void> {
    this.running = this.running.catch(() => {}).then(() => this.runNow());
    return this.running;
  }

  private async runNow() {
    const { vault } = this.where;
    // Not in the usual folder when the vault has chosen another one.
    if (vault.cachedRead(TASK_SETTINGS) === undefined) await readSettings(vault, TASK_SETTINGS);
    if (isOn("habits")) await moveOldHabits(this.where);
    const lists = new Map<string, { name: string; notes: TaskItem[] }>();
    for (const item of wholeNotes(vault)) {
      const name = item.list!;
      const list = lists.get(key(name)) ?? { name, notes: [] };
      lists.set(key(name), { ...list, notes: [...list.notes, item] });
    }
    // The last task of a list can be gone, and its line still there.
    const now = new Set([...lists.values()].flatMap((l) => l.notes.map((n) => key(n.path))));
    const gone = [...this.same.keys()].filter((path) => !now.has(path) && !vault.exists(path));
    for (const path of gone) {
      const name = this.lists.get(path);
      if (name && !lists.has(key(name))) lists.set(key(name), { name, notes: [] });
    }
    const isGone = (path: string) => gone.includes(key(path));
    const all = [...lists.values()].flatMap((l) => l.notes);
    const others = otherNotes(vault);
    // Ticks first, wherever they are, and then all lines follow the tasks.
    const status = new Map(all.map((n) => [n, n.status]));
    for (const { name, notes } of lists.values()) await this.readTicks(listFile(vault, name).path, notes, status);
    for (const { path } of others) await this.readTicks(path, all, status, true);
    const listed = (notes: TaskItem[]) => notes.map((n) => ({ path: n.path, status: status.get(n)! }));
    for (const { name, notes } of lists.values()) await this.write(listFile(vault, name), (source) => syncList(source, listed(notes), isGone));
    for (const { path } of others) await this.write({ path, isThere: true }, (source) => syncList(source, listed(all), isGone, true));
    for (const path of gone) this.forget(path);
    // A list was renamed, or a note came to it. Later, another list in its text is a wish: see taskHead.
    for (const { path } of all) if (!this.lists.has(key(path))) await writeListIn(this.where, path);
    for (const { path, list } of all) await this.describe(path, list!);
    for (const n of all) {
      this.same.set(key(n.path), status.get(n)!);
      this.lists.set(key(n.path), n.list!);
    }
  }

  /** The sentence in the description says what the first line does, whoever changed that. */
  private async describe(path: string, list: string) {
    const { vault, saves } = this.where;
    const again = (source: string) => {
      const next = describeAgain(source, stem(path), list);
      return next === source ? null : next;
    };
    if (vault.lockOf(path) === null && again(vault.cachedRead(path) ?? "") !== null) await editNote(vault, saves, path, again);
  }

  private forget(path: string) {
    this.same.delete(path);
    this.lists.delete(path);
  }

  private async readTicks(path: string, notes: TaskItem[], known: Map<TaskItem, Status>, inOtherNote = false) {
    const { vault } = this.where;
    if (!vault.exists(path) || vault.lockOf(path) !== null) return;
    for (const { text, status } of tasksOf(vault.cachedRead(path) ?? "")) {
      const note = noteOfLine(text, notes, inOtherNote);
      if (!note || status === inBox(known.get(note)!) || known.get(note) !== note.status || !this.isLineNewer(status, note, path)) continue;
      const isRepeating = note.task.repeat !== null && status === "done";
      if (!isRepeating || !this.isDoneToday(note)) await setStatus(this.where, note, status);
      // One that repeats is open again, and so is its line.
      known.set(note, isRepeating ? "todo" : status);
    }
  }

  private async write({ path, isThere }: { path: string; isThere: boolean }, change: (source: string) => string) {
    const { vault, saves } = this.where;
    if (vault.lockOf(path) !== null) return;
    const sync = (source: string) => {
      const next = change(source);
      return next === source ? null : next;
    };
    const next = sync(isThere ? (vault.cachedRead(path) ?? "") : "");
    if (next === null) return;
    if (isThere) await editNote(vault, saves, path, sync);
    else await vault.create(path, next);
  }

  /** Another device has seen the same tick, and the note is here before its line. */
  private isDoneToday(item: TaskItem) {
    return !!item.task.due && !isWaiting(item) && doneDays(this.where.vault.cachedRead(item.path) ?? "").includes(isoDay(new Date()));
  }

  /** Whether the box in the list was ticked, and not the note changed. */
  private isLineNewer(line: Status, note: TaskItem, listPath: string) {
    const before = this.same.get(key(note.path));
    if (before !== undefined) return note.status === before;
    // Changed while no device had Quanta open. A list also changes for other reasons, so only a tick counts.
    const { vault } = this.where;
    return line === "done" && (vault.getEntry(listPath)?.mtime ?? 0) > (vault.getEntry(note.path)?.mtime ?? 0);
  }
}
