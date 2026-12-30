// What reminds in a vault, and when its owner sleeps. The server has one list of reminders for all devices, so the choice is kept in the vault.

import { addDays, isoDay } from "@/lib/days";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { againOf } from "./early";
import { dateOfMoment, isByClock } from "./repeat";
import { changeTaskSettings, parseTaskSettings } from "./settings";
import type { TaskItem } from "./vault";

export interface Sleep {
  on: boolean;
  /** "22:00" */
  from: string;
  to: string;
}
export interface ReminderChoices {
  tasks: boolean;
  habits: boolean;
  sleep: Sleep;
}

export const USUAL_CHOICES: ReminderChoices = { tasks: true, habits: true, sleep: { on: true, from: "22:00", to: "07:00" } };

const timeIn = (written: unknown, usual: string) => (typeof written === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(written) ? written : usual);
export function readChoices(text: string): ReminderChoices {
  const { tasks, habits, sleep } = (parseTaskSettings(text).reminders ?? {}) as { tasks?: unknown; habits?: unknown; sleep?: Partial<Record<keyof Sleep, unknown>> };
  const usual = USUAL_CHOICES.sleep;
  return { tasks: tasks !== false, habits: habits !== false, sleep: { on: sleep?.on !== false, from: timeIn(sleep?.from, usual.from), to: timeIn(sleep?.to, usual.to) } };
}
export const changeChoices = (vault: VaultStore, patch: Partial<ReminderChoices>) =>
  changeTaskSettings(vault, (was) => ({ ...was, reminders: { ...readChoices(JSON.stringify(was)), ...patch } }));

const clock = (at: Date) => `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;

/**
 * When a reminder of a habit comes: one in the night waits until the morning, and one that comes again anyway is left out (null).
 * One at a time that was chosen for the habit still comes, such as a prayer at 5.
 */
export function afterSleep({ task }: Pick<TaskItem, "task">, at: Date, { on, from, to }: Sleep): Date | null {
  const time = clock(at);
  const isAsleep = from < to ? time > from && time < to : from !== to && (time > from || time < to);
  if (!on || !isAsleep) return at;
  const again = againOf(task.remind);
  const isChosen = !!task.time && !!task.repeat && !isByClock(task.repeat) && (!again || time === task.time.slice(0, 5));
  if (isChosen) return at;
  if (again) return null;
  return dateOfMoment(isoDay(time > from && from > to ? addDays(at, 1) : at), to);
}
