// From what an AI proposes to what would happen in this vault: shown first, and done only when the user accepts it.

import { dayLabel, isoDay } from "@/lib/days";
import { changedItem } from "@/lib/prompt";
import { tagsOf } from "@/lib/tasks/format";
import { habitOf, isHabit } from "@/lib/tasks/habits";
import type { TaskItems } from "@/lib/tasks/items";
import { habitList, INBOX, listCalled, listLabel, listName } from "@/lib/tasks/lists";
import { parseQuick, type Quick } from "@/lib/tasks/quick";
import { type NewTask, removeTask, saveTask, setHabitDay, setStatus, type TaskItem, type Where } from "@/lib/tasks/vault";
import { addDescribed } from "@/lib/tasks/description";
import { ensurePeriodNote } from "@/lib/templates";
import { editNote } from "@/lib/vault/edit";
import { isHidden, isMarkdown, key, parentOf, stem, validateName } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { append } from "@/lib/voice/notes";
import type { Action, Kind } from "./actions";

/** The vault as it is now, and what is turned on. */
export interface There extends Pick<TaskItems, "tasks" | "habits"> {
  vault: VaultStore;
  /** Null when there are no tasks, or no habits, in this app. */
  lists: string[] | null;
  routines: string[] | null;
  statuses: string[];
  hasDailyNotes: boolean;
  now: Date;
}

export interface Plan {
  /** What it is: "New task in Home". */
  label: string;
  /** What it is about: "Call Omar". */
  title: string;
  /** How the task will be. */
  task?: Pick<NewTask, "due" | "time" | "remind" | "repeat" | "priority"> & { tags: string[]; newList: string | null };
  /** What will be in the note. */
  text?: { before: string; after: string };
  /** Why it cannot be done. */
  problem?: string;
  /** @returns The note to open. */
  run?: (where: Where) => Promise<string | null>;
}

/** What is wrong with a proposal, for the user. */
class Problem extends Error {}

export function planOf(action: Action, there: There): Plan {
  try {
    return PLANNERS[action.do](action, there);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    const { title, item, path } = action.fields;
    return { label: LABELS[action.do], title: title ?? item ?? path ?? "", problem: error.message };
  }
}

const LABELS: Record<Kind, string> = {
  task: "New task",
  habit: "New habit",
  change: "Change",
  done: "Mark as done",
  delete: "Delete",
  note: "New note",
  append: "Add to a note",
  today: "Write in today's note",
  edit: "Change a note",
  move: "Move a note",
};

const PLANNERS: Record<Kind, (action: Action, there: There) => Plan> = {
  task: (action, there) => planNew(action, there, false),
  habit: (action, there) => planNew(action, there, true),

  change(action, there) {
    const item = itemOf(action, there);
    const ofHabits = isHabit(item);
    const quick = quickOf(action, there);
    const list = listFor(action, there, ofHabits) ?? item.list ?? undefined;
    const tags = [...tagsOf(item.task.body), ...action.tags];
    const title = action.fields.title ? bodyOf(oneLine(action.fields.title), tags) : tagged(action.tags);
    const task = changedItem(item, { ...quick, title }, there.now);
    return {
      label: LABELS.change,
      title: item.title === task.body ? item.title : `${item.title} → ${task.body}`,
      task: { ...task, tags: [], newList: list !== item.list ? listLabel(list!) : null },
      run: async (where) => (await saveTask(where, item, { task, status: quick.status ?? undefined, list }, there.now), null),
    };
  },

  done(action, there) {
    const item = itemOf(action, there);
    if (isHabit(item)) return { label: "Done for today", title: item.title, run: async (where) => (await setHabitDay(where, item, isoDay(there.now), true, there.now), null) };
    return { label: LABELS.done, title: item.title, run: async (where) => (await setStatus(where, item, "done", there.now), null) };
  },

  delete(action, there) {
    const item = itemOf(action, there);
    return { label: isHabit(item) ? "Delete the habit" : "Delete the task", title: item.title, run: async (where) => (await removeTask(where, item), null) };
  },

  note(action, there) {
    const path = newPath(action.fields.path ?? action.fields.title, there.vault);
    const text = action.fields.text?.trim() ?? "";
    return {
      label: parentOf(path) ? `New note in ${parentOf(path)}` : LABELS.note,
      title: stem(path),
      text: { before: "", after: text },
      run: async ({ vault }) => (await vault.create(path, text && `${text}\n`), path),
    };
  },

  append(action, there) {
    const path = noteAt(action.fields.path, there.vault);
    const text = said(action, "text");
    const before = there.vault.cachedRead(path) ?? "";
    return { label: `Add to ${stem(path)}`, title: "", text: { before, after: append(before, text) }, run: ({ vault, saves }) => write(vault, saves, path, (now) => append(now, text)) };
  },

  today(action, there) {
    if (!there.hasDailyNotes) throw new Problem("The calendar with the daily notes is turned off.");
    const text = said(action, "text");
    return {
      label: LABELS.today,
      title: dayLabel(isoDay(there.now)),
      text: { before: "", after: text },
      run: async ({ vault, saves }) => {
        const path = await ensurePeriodNote(vault, "day", there.now);
        if (vault.lockOf(path)) throw new Error("Today's note is in a locked folder.");
        return write(vault, saves, path, (now) => append(now, text));
      },
    };
  },

  edit(action, there) {
    const path = noteAt(action.fields.path, there.vault);
    const old = said(action, "old");
    const next = action.fields.new ?? "";
    const before = there.vault.cachedRead(path) ?? "";
    return { label: `Change ${stem(path)}`, title: "", text: { before, after: replaced(before, old, next) }, run: ({ vault, saves }) => write(vault, saves, path, (now) => replaced(now, old, next)) };
  },

  move(action, there) {
    const path = noteAt(action.fields.path, there.vault);
    const to = newPath(action.fields.to, there.vault, false);
    return {
      label: parentOf(to) === parentOf(path) ? "Rename a note" : `Move to ${parentOf(to) || "the top of the vault"}`,
      title: stem(to) === stem(path) ? stem(path) : `${stem(path)} → ${stem(to)}`,
      run: async ({ renameTo }) => {
        if (!(await renameTo?.(path, to))) throw new Error("It could not be moved.");
        return to;
      },
    };
  },
};

// ---------- tasks and habits ----------

function planNew(action: Action, there: There, ofHabits: boolean): Plan {
  const lists = ofHabits ? there.routines : there.lists;
  if (!lists) throw new Problem(ofHabits ? "Habits are turned off on this server." : "Tasks are turned off on this server.");
  const quick = quickOf(action, there);
  const title = bodyOf(oneLine(said(action, "title")), action.tags);
  const list = listFor(action, there, ofHabits) ?? (ofHabits ? habitList(INBOX) : INBOX);
  const task: NewTask = ofHabits
    ? { ...habitOf({ ...quick, title }, "every day", null, there.now), status: "todo" }
    : { body: title, due: quick.due, time: quick.time, remind: quick.remind, repeat: quick.repeat, priority: quick.priority, finished: null, status: quick.status && quick.status !== "done" ? quick.status : "todo" };
  const isInbox = key(listName(list)) === key(INBOX);
  return {
    label: ofHabits ? (isInbox ? LABELS.habit : `New habit in ${listName(list)}`) : `New task in ${listName(list)}`,
    title: action.fields.title.trim(),
    // The first day of a habit says nothing that its rule does not say.
    task: { ...task, due: ofHabits ? null : task.due, tags: tagsOf(title), newList: isInbox || lists.includes(list) ? null : listName(list) },
    text: action.fields.details?.trim() ? { before: "", after: action.fields.details.trim() } : undefined,
    run: (where) => addDescribed(where, list, task, action.fields.details?.trim()),
  };
}

const tagged = (tags: string[]) => tags.map((t) => `#${t}`).join(" ");
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const bodyOf = (title: string, tags: string[]) => [title, tagged([...new Set(tags)].filter((t) => !tagsOf(title).some((there) => key(there) === key(t))))].filter(Boolean).join(" ");

/** The words for days and rules are read by the same code as those that the user types. What it does not know is not left out silently. */
function quickOf({ fields }: Action, { now, statuses }: There): Quick {
  const signs = [["day", "@", "due"], ["time", "@", "time"], ["repeat", "*", "repeat"], ["remind", "^", "remind"], ["priority", "!", "priority"], ["status", "%", "status"]] as const;
  const written = signs.filter(([name]) => fields[name]?.trim() && !/^(none|no|null)$/i.test(fields[name].trim()));
  // Together, since a rule and a day depend on each other.
  const text = written.map(([name, sign]) => {
    const value = fields[name].trim().replace(/^[@^*!%]/, "");
    return name === "status" && /\s/.test(value) && !/^to do$/i.test(value) ? `%"${value}"` : sign + value;
  });
  const quick = parseQuick(text.join(" "), now, { symbolsOnly: true, statuses });
  for (const [name, , field] of written) if (quick[field] === null) throw new Problem(`"${fields[name]}" was not understood.`);
  if (quick.title) throw new Problem(`"${quick.title.replace(/^[@^*!%]/, "")}" was not understood.`);
  return quick;
}

function listFor({ fields }: Action, { lists, routines }: There, ofHabits: boolean): string | null {
  const name = fields.list?.trim().replace(/^~/, "");
  if (!name) return null;
  const problem = name.split("/").map(validateName).find(Boolean);
  if (problem) throw new Problem(problem);
  if (isHidden(name)) throw new Problem("A name cannot begin with a dot.");
  return listCalled(name, (ofHabits ? routines : lists) ?? [], ofHabits);
}

/** The task that is meant by its title: an open one first. */
function itemOf(action: Action, { vault, tasks, habits }: There): TaskItem {
  const name = key(said(action, "item").replace(/^\[\[|\]\]$/g, ""));
  const named = [...tasks, ...habits].filter((i) => (key(i.title) === name || key(i.task.body) === name) && !vault.lockOf(i.path));
  const open = named.filter((i) => !i.done);
  const fitting = open.length ? open : named;
  if (!fitting.length) throw new Problem("There is no task or habit with this name.");
  if (fitting.length > 1) throw new Problem("There are several with this name. Choose the right one on the page with the tasks.");
  return fitting[0];
}

// ---------- notes ----------

function said(action: Action, name: string) {
  const text = action.fields[name]?.trim();
  if (!text) throw new Problem(`The AI left out "${name}".`);
  return text;
}

const withEnding = (path: string) => (isMarkdown(path) ? path : `${path}.md`);

function checked(raw: string | undefined, vault: VaultStore): string {
  const path = withEnding((raw ?? "").trim().replace(/^\[\[|\]\]$/g, "").replace(/^\/+/, ""));
  const problem = path.split("/").map((part, i, all) => validateName(i === all.length - 1 ? part.slice(0, -3) : part)).find(Boolean);
  if (problem) throw new Problem(problem);
  // Settings and the code of plugins are in such folders.
  if (isHidden(path)) throw new Problem("This is in a hidden folder.");
  if (vault.lockOf(path)) throw new Problem("This is in a locked folder.");
  return path;
}

/** @param another Whether it gets another name when there is one already. */
function newPath(raw: string | undefined, vault: VaultStore, another = true): string {
  const path = checked(raw, vault);
  if (!vault.exists(path)) return path;
  if (!another) throw new Problem("There is another note with this name.");
  return vault.getAvailablePath(parentOf(path), stem(path), "md");
}

function noteAt(raw: string | undefined, vault: VaultStore): string {
  const path = checked(raw, vault);
  const notes = vault.getMarkdownFiles();
  const exact = notes.find((f) => key(f.path) === key(path));
  if (exact) return exact.path;
  const named = path.includes("/") ? [] : notes.filter((f) => key(stem(f.path)) === key(stem(path)));
  if (named.length !== 1) throw new Problem("There is no note with this name.");
  return checked(named[0].path, vault);
}

function replaced(text: string, old: string, next: string): string {
  const at = text.indexOf(old);
  if (at < 0) throw new Problem("The passage to change is not in the note.");
  if (text.includes(old, at + 1)) throw new Problem("The passage to change is in the note more than once.");
  return text.slice(0, at) + next + text.slice(at + old.length);
}

async function write(vault: VaultStore, saves: Where["saves"], path: string, change: (now: string) => string) {
  await editNote(vault, saves, path, change);
  return path;
}
