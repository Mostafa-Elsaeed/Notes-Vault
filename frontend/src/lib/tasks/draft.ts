// A task that is being changed beside the list. There is no button to save: what is changed is written after a moment, and when its field is left.

import { finishedOn } from "./finish";
import type { Task } from "./format";
import type { Status } from "./lines";
import { detailsOf, joinParts, splitParts } from "./note";
import { follow } from "./places";
import { addPart, changeTask, isWhole, makeNote, moveToList, type TaskItem, tasksIn, type Where, WHOLE, writeDetails } from "./vault";

const WAIT_MS = 800;

export interface Edits {
  task?: Partial<Task>;
  status?: Status;
  details?: { before: string; now: string };
}

export class TaskDraft {
  private edits: Edits = {};
  /** On its way to the note. The fields show it until it is there. */
  private writing: Edits = {};
  private shown: Edits = {};
  /** The details as they were written last, while they are being changed. */
  private typing: { base: string; parts: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue = Promise.resolve();
  private listeners = new Set<() => void>();

  constructor(
    private where: Where,
    private item: TaskItem,
    private onProblem: (error: Error) => void,
    /** It has another name, or is a note now. Null when it is not known where it went. */
    private onMoved: (item: TaskItem | null) => void,
  ) {}

  /** What is not in the note yet. */
  getEdits = () => this.shown;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** @param when "later" for what is typed, and "left" for what is only ready when its field is left. */
  change({ task, ...others }: Edits, when: "now" | "later" | "left") {
    this.set({ ...this.edits, ...others, ...(task && { task: { ...this.edits.task, ...task } }) });
    if (when === "left") return;
    clearTimeout(this.timer);
    if (when === "now") void this.save();
    else this.timer = setTimeout(() => void this.save(), WAIT_MS);
  }

  /** What is written below the first line of the note, without the parts at its end. */
  details = () => splitParts(this.shown.details?.now ?? this.written()).text;

  startDetails() {
    const base = this.shown.details?.now ?? this.written();
    this.typing = { base, parts: splitParts(base).parts };
  }
  setDetails(text: string) {
    if (!this.typing) this.startDetails();
    this.change({ details: { before: this.typing!.base, now: joinParts(text, this.typing!.parts) } }, "later");
  }
  endDetails() {
    this.typing = null;
    if (this.edits.details) void this.save();
  }

  private written = () => (isWhole(this.item) ? detailsOf(this.where.vault.cachedRead(this.item.path) ?? "") : "");

  save(): Promise<void> {
    clearTimeout(this.timer);
    return this.inTurn(async (item) => {
      const { task, status, details } = this.edits;
      const body = task?.body?.replace(/\s+/g, " ").trim();
      // While a year is typed, it is the year 2 for a moment. A task without a text is none.
      if (body === "" || (task?.due && task.due < "1900")) return item;
      const wanted = this.edits;
      this.writing = wanted;
      this.edits = {};
      try {
        if (details && details.now !== details.before) {
          await writeDetails(this.where, item.path, details.before, details.now);
          if (this.typing) this.typing.base = details.now;
        }
        if (!task && !status) return item;
        const change = (t: Task) => ({ ...t, ...task, ...(body && { body }) });
        const path = await changeTask(this.where, item, (t) => (status ? finishedOn(change(t), status) : change(t)), status);
        return path === item.path ? this.again(item) : { ...item, path };
      } catch (error) {
        // Still in its fields, to try again. What was typed in the meantime counts more.
        this.edits = { ...wanted, ...this.edits };
        throw error;
      } finally {
        this.writing = {};
        this.set(this.edits);
      }
    });
  }

  async moveTo(list: string) {
    await this.save();
    await this.inTurn(async (item) => {
      const path = await moveToList(this.where, item, list);
      return path ? { ...item, path } : null;
    });
  }

  async addPart(text: string) {
    await this.save();
    await this.inTurn(async (item) => {
      await addPart(this.where, item, text);
      return this.again(item);
    });
  }

  /** Gives it a note of its own, with room for details. */
  async makeNote() {
    await this.save();
    await this.inTurn(async (item) => ({ ...item, path: await makeNote(this.where, item), index: WHOLE }));
  }

  /** One after the other: each change starts from the text that the one before has written. */
  private inTurn(work: (item: TaskItem) => Promise<TaskItem | null>): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        const now = await work(this.again(this.item));
        if (now) this.item = now;
        this.onMoved(now);
      } catch (error) {
        this.onProblem(error as Error);
      }
    });
    return this.queue;
  }

  /** The task as it is in the note now. */
  private again(item: TaskItem): TaskItem {
    const { vault } = this.where;
    const meta = vault.getFileCache(item.path);
    return (meta && follow(tasksIn(vault, item.path, meta), item)) ?? item;
  }

  private set(edits: Edits) {
    this.edits = edits;
    const task = { ...this.writing.task, ...edits.task };
    this.shown = { ...this.writing, ...edits, ...(Object.keys(task).length > 0 && { task }) };
    this.listeners.forEach((listener) => listener());
  }
}
