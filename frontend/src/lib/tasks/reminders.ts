// When to remind of which task. The server keeps the list, and tells the devices when it is time.

import type { ReminderItem } from "@/lib/api";
import { dateOf } from "@/lib/days";
import { AT_ITS_TIME, before } from "./early";
import type { Task } from "./format";
import type { TaskItem } from "./vault";

/** For tasks that have a day and no time. */
const MORNING = "09:00";
const MOST = 500;
/** The server drops what is not in the list, so what is due right now must still be there. */
const LATE_MS = 12 * 60 * 60 * 1000;

export function reminderTime({ due, time, remind }: Pick<Task, "due" | "time" | "remind">): Date | null {
  if (!due || (!time && remind === null)) return null;
  const at = dateOf(due);
  const [hours, minutes] = (time ?? MORNING).split(":").map(Number);
  at.setHours(hours, minutes);
  return Number.isNaN(at.getTime()) ? null : before(at, remind ?? AT_ITS_TIME);
}

export function remindersOf(items: TaskItem[], now = new Date()): ReminderItem[] {
  return items
    .flatMap(({ done, task, title, path }) => {
      const at = done ? null : reminderTime(task)?.getTime();
      return at && at > now.getTime() - LATE_MS ? [{ at, title, path }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}
