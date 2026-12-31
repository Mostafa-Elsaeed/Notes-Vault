// The tasks in columns, and what moving one to another column changes.

import { addDays, isoDay } from "@/lib/days";
import { type Priority, type Task, withDue } from "./format";
import { isOwnStatus, type Status } from "./lines";
import { listName } from "./lists";
import { type StatusLook, STATUSES, withUsed } from "./statuses";
import { byDay, byFinish, canHaveOwnStatus, changeTask, moveToList, setStatus, type TaskItem, type Where } from "./vault";
import { key } from "@/lib/vault/paths";

export type BoardBy = "status" | "priority" | "list";

/** What a new task gets from the place where it is added. */
export interface Preset {
  day?: string;
  time?: string;
  list?: string;
  priority?: Priority;
  tag?: string;
  status?: Status;
}

export interface Column {
  id: string;
  name: string;
  items: TaskItem[];
  /** Null when a task cannot be put there. */
  preset: Preset | null;
  hint?: string;
  colour?: StatusLook["colour"];
  /** What moving a task there does, when it is more than the preset. */
  change?: (task: Task) => Task;
}

export const PRIORITIES: { value: NonNullable<Priority> | "none"; label: string }[] = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
  { value: "none", label: "None" },
];
export const priorityOf = (value: string) => (value === "none" ? null : (value as Priority));

/** Those that a task can have. */
export const statusesFor = (item: TaskItem, all: StatusLook[]) => withUsed(canHaveOwnStatus(item) ? all : all.filter((s) => !isOwnStatus(s.value)), [item.status]);

/** @param items Without the parts of other tasks. Done ones are only on the board that has a column for them. */
export function columnsOf(items: TaskItem[], by: BoardBy, lists: string[], statuses: StatusLook[] = STATUSES): Column[] {
  if (by === "status") {
    return withUsed(statuses, new Set(items.map((i) => i.status))).map(({ value, label, colour }) => ({
      id: value,
      name: label,
      colour,
      items: items.filter((i) => key(i.status) === key(value)).sort(value === "done" ? byFinish : byDay),
      preset: { status: value },
    }));
  }
  const open = items.filter((i) => !i.done).sort(byDay);
  if (by === "priority") {
    return PRIORITIES.map(({ value, label }) => ({ id: value, name: value === "none" ? "No priority" : label, items: open.filter((i) => (i.task.priority ?? "none") === value), preset: { priority: priorityOf(value) } }));
  }
  return lists.map((name) => ({ id: name, name: listName(name), items: open.filter((i) => i.list !== null && key(i.list) === key(name)), preset: { list: name } }));
}

/** A week later is not urgent, and the task is not forgotten. */
const LATER_DAYS = 7;

/** The Eisenhower matrix. Important is a high or medium priority, and urgent is what is late or for today or tomorrow. */
export function matrixOf(items: TaskItem[], now = new Date()): Column[] {
  const tomorrow = isoDay(addDays(now, 1));
  const isUrgent = ({ due }: Task) => !!due && due <= tomorrow;
  const isImportant = ({ priority }: Task) => priority === "high" || priority === "medium";
  const open = items.filter((i) => !i.done).sort(byDay);
  const field = (id: string, name: string, hint: string, important: boolean, urgent: boolean): Column => ({
    id,
    name,
    hint,
    items: open.filter(({ task }) => isImportant(task) === important && isUrgent(task) === urgent),
    preset: { ...(important && { priority: "high" }), ...(urgent && { day: isoDay(now) }) },
    change: (t) => {
      const next = isUrgent(t) === urgent ? t : withDue(t, isoDay(addDays(now, urgent ? 0 : LATER_DAYS)));
      return isImportant(t) === important ? next : { ...next, priority: important ? "high" : null };
    },
  });
  return [
    field("first", "Do first", "Urgent and important", true, true),
    field("plan", "Plan", "Important, not urgent", true, false),
    field("quick", "Do quickly", "Urgent, not important", false, true),
    field("later", "Later", "Not urgent, not important", false, false),
  ];
}

export async function moveToColumn(where: Where, item: TaskItem, column: Column) {
  const { preset, items } = column;
  if (!preset || items.includes(item)) return;
  if (column.change) await changeTask(where, item, column.change);
  else if (preset.status) await setStatus(where, item, preset.status);
  else if (preset.list) await moveToList(where, item, preset.list);
  else await changeTask(where, item, (t) => ({ ...t, priority: preset.priority ?? null }));
}
