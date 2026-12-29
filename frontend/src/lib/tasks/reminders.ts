// When to remind of which task. The server keeps the list, and tells the devices when it is time.

import type { ReminderItem } from "@/lib/api";
import { addDays, dateOf, isoDay } from "@/lib/days";
import { AT_ITS_TIME, before } from "./early";
import type { Task } from "./format";
import { isHabit } from "./habits";
import { nextDay } from "./repeat";
import type { TaskItem } from "./vault";

/** For tasks that have a day and no time. */
const MORNING = "09:00";
const MOST = 500;
/** The server drops what is not in the list, so what is due right now must still be there. */
const LATE_MS = 12 * 60 * 60 * 1000;

/** A habit that was missed is not done with: it reminds on its next days, too, also when Quanta was not opened since. */
const HABIT_DAYS = 14;

function daysOf(item: TaskItem, now: Date): (string | null)[] {
  const { due, repeat } = item.task;
  if (!due || !isHabit(item)) return [due];
  const days = [due];
  const end = isoDay(addDays(now, HABIT_DAYS));
  // The first ones can be long ago.
  if (due < isoDay(now)) days.push(nextDay(repeat!, due, isoDay(addDays(now, -1))));
  for (let day = nextDay(repeat!, days.at(-1)!, days.at(-1)!); day <= end; day = nextDay(repeat!, day, day)) days.push(day);
  return days;
}

export function reminderTime({ due, time, remind }: Pick<Task, "due" | "time" | "remind">): Date | null {
  if (!due || (!time && remind === null)) return null;
  const at = dateOf(due);
  const [hours, minutes] = (time ?? MORNING).split(":").map(Number);
  at.setHours(hours, minutes);
  return Number.isNaN(at.getTime()) ? null : before(at, remind ?? AT_ITS_TIME);
}

/** @param more Others than those of tasks. */
export function remindersOf(items: TaskItem[], now = new Date(), more: ReminderItem[] = []): ReminderItem[] {
  return items
    .filter((item) => !item.done)
    .flatMap((item) =>
      daysOf(item, now).flatMap((due) => {
        const at = reminderTime({ ...item.task, due })?.getTime();
        return at && at > now.getTime() - LATE_MS ? [{ at, title: item.title, path: item.path }] : [];
      }),
    )
    .concat(more)
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}
