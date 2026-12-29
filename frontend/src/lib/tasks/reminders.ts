// When to remind of which task. The server keeps the list, and tells the devices when it is time.

import type { ReminderItem } from "@/lib/api";
import { addDays, isoDay } from "@/lib/days";
import { AT_ITS_TIME, before } from "./early";
import type { Task } from "./format";
import { isHabit } from "./habits";
import { dateOfMoment, isByClock, type Moment, MORNING, nextMoment } from "./repeat";
import type { TaskItem } from "./vault";

const MOST = 500;
/** The server drops what is not in the list, so what is due right now must still be there. */
const LATE_MS = 12 * 60 * 60 * 1000;

/** A habit that was missed is not done with: it reminds on its next days, too, also when Quanta was not opened since. */
const HABIT_DAYS = 14;
/** What comes back every few minutes must not take the place of all others. The list is made again while Quanta is open. */
const MOST_OF_ONE = 100;
/** Nobody wants a notification every second. */
const MINUTE_MS = 60 * 1000;

/** What is only there again after it is done reminds once, unless it is for more than once a day. */
function momentsOf(item: TaskItem, now: Date): Moment[] {
  const { due, time, repeat } = item.task;
  const first = { due, time };
  if (!due || !repeat || !(isHabit(item) || isByClock(repeat))) return [first];
  const all: Moment[] = [first];
  const end = isoDay(addDays(now, HABIT_DAYS));
  // The first ones can be long ago.
  const yesterday = addDays(now, -1);
  let last: Moment = first;
  if (isByClock(repeat)) last = nextMoment(repeat, first, now);
  else if (due < isoDay(now)) last = nextMoment(repeat, first, yesterday);
  if (last !== first) all.push(last);
  while (all.length < MOST_OF_ONE) {
    const from = dateOfMoment(last.due!, last.time ?? MORNING);
    last = nextMoment(repeat, last, isByClock(repeat) ? new Date(from.getTime() + MINUTE_MS - 1000) : from);
    if (last.due! > end) break;
    all.push(last);
  }
  return all;
}

export function reminderTime({ due, time, remind }: Pick<Task, "due" | "time" | "remind">): Date | null {
  if (!due || (!time && remind === null)) return null;
  const at = dateOfMoment(due, time ?? MORNING);
  return Number.isNaN(at.getTime()) ? null : before(at, remind ?? AT_ITS_TIME);
}

/** @param more Others than those of tasks. */
export function remindersOf(items: TaskItem[], now = new Date(), more: ReminderItem[] = []): ReminderItem[] {
  return items
    .filter((item) => !item.done)
    .flatMap((item) =>
      momentsOf(item, now).flatMap((moment) => {
        const at = reminderTime({ ...item.task, ...moment })?.getTime();
        return at && at > now.getTime() - LATE_MS ? [{ at, title: item.title, path: item.path }] : [];
      }),
    )
    .concat(more)
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}
