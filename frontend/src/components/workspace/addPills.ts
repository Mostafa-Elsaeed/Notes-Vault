// The buttons under the field for something new. Each stands for one symbol.

import type { Symbol } from "@/lib/tasks/suggest";
import type { Mark } from "@/lib/tasks/typedText";

export type PillKind = Exclude<Mark["kind"], "status">;
export interface AddPill {
  kind: PillKind;
  name: string;
}

export const SYMBOL_OF: Record<PillKind, Symbol> = { day: "@", time: "@", remind: "^", repeat: "*", priority: "!", list: "~", tag: "#" };

export const TASK_PILLS: AddPill[] = [
  { kind: "day", name: "Day" },
  { kind: "time", name: "Time" },
  { kind: "remind", name: "Reminder" },
  { kind: "repeat", name: "Repeat" },
  { kind: "priority", name: "Priority" },
  { kind: "list", name: "List" },
  { kind: "tag", name: "Tag" },
];
/** A habit has no day and no priority. */
export const HABIT_PILLS: AddPill[] = [
  { kind: "repeat", name: "Repeat" },
  { kind: "time", name: "Time" },
  { kind: "remind", name: "Reminder" },
  { kind: "list", name: "Routine" },
  { kind: "tag", name: "Area" },
];
