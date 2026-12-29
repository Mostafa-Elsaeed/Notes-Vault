// Keeps the files of the lists and the notes of the tasks the same, whoever changed them: this app, another device or another editor.

import { editNote, readSettings } from "@/lib/vault/edit";
import { key } from "@/lib/vault/paths";
import { type Status, tasksOf } from "./lines";
import { noteOfLine, syncList } from "./listFile";
import { TASK_SETTINGS } from "./settings";
import { listFile, setStatus, type TaskItem, type Where, wholeNotes } from "./vault";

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
    // Not in the usual folder when the vault has chosen another one.
    if (this.where.vault.cachedRead(TASK_SETTINGS) === undefined) await readSettings(this.where.vault, TASK_SETTINGS);
    const lists = new Map<string, { name: string; notes: TaskItem[] }>();
    for (const item of wholeNotes(this.where.vault)) {
      const name = item.list!;
      const list = lists.get(key(name)) ?? { name, notes: [] };
      lists.set(key(name), { ...list, notes: [...list.notes, item] });
    }
    // The last task of a list can be gone, and its line still there.
    const now = new Set([...lists.values()].flatMap((l) => l.notes.map((n) => key(n.path))));
    const gone = [...this.same.keys()].filter((path) => !now.has(path) && !this.where.vault.exists(path));
    for (const path of gone) {
      const name = this.lists.get(path);
      if (name && !lists.has(key(name))) lists.set(key(name), { name, notes: [] });
    }
    for (const { name, notes } of lists.values()) await this.keep(name, notes, new Set(gone));
    for (const path of gone) this.forget(path);
  }

  private forget(path: string) {
    this.same.delete(path);
    this.lists.delete(path);
  }

  private async keep(name: string, notes: TaskItem[], gone: Set<string>) {
    const { vault, saves } = this.where;
    const { path, isThere } = listFile(vault, name);
    if (vault.lockOf(path) !== null) return;
    const statuses = new Map(notes.map((n) => [n, n.status]));
    if (isThere) {
      for (const { text, status } of tasksOf(vault.cachedRead(path) ?? "")) {
        const note = noteOfLine(text, notes);
        if (!note || status === note.status || !this.isLineNewer(status, note, path)) continue;
        await setStatus(this.where, note, status);
        statuses.set(note, status);
      }
    }
    const listed = notes.map((n) => ({ path: n.path, status: statuses.get(n)! }));
    const sync = (source: string) => {
      const next = syncList(source, listed, (target) => gone.has(key(target)));
      return next === source ? null : next;
    };
    const next = sync(isThere ? (vault.cachedRead(path) ?? "") : "");
    if (next !== null && isThere) await editNote(vault, saves, path, sync);
    else if (next !== null) await vault.create(path, next);
    for (const { path: note, status } of listed) {
      this.same.set(key(note), status);
      this.lists.set(key(note), name);
    }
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
