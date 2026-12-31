// When to remind of which task. The server keeps the list, and tells the devices when it is time.

import type { ReminderItem } from "@/lib/api";
import { addDays, isoDay } from "@/lib/days";
import { againOf, AT_ITS_TIME, before } from "./early";
import { addLength, isInDays } from "./length";
import type { Task } from "./format";
import { apart, isHabit } from "./habits";
import { afterSleep, type ReminderChoices, USUAL_CHOICES } from "./reminderChoices";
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

/** Again and again: from its time on, and on the days after that from the morning on, but not at night. */
const NIGHT = "22:00";
function againFrom(first: Moment, length: string, isEachDay: boolean, now: Date, until = NIGHT): Date[] {
  const start = dateOfMoment(first.due!, first.time ?? MORNING);
  if (Number.isNaN(start.getTime())) return [];
  // Every day or longer is always at the same time.
  if (isInDays(length)) {
    const all = [start];
    while (all.length < HABIT_DAYS) all.push(addLength(all.at(-1)!, length));
    return all;
  }
  const all: Date[] = [];
  const today = isoDay(now);
  for (let i = 0; i < HABIT_DAYS && all.length < MOST_OF_ONE; i++) {
    const day = isoDay(addDays(first.due! < today ? now : start, i));
    let at = dateOfMoment(day, day === first.due || isEachDay ? (first.time ?? MORNING) : MORNING);
    // What begins late goes on until midnight.
    const night = dateOfMoment(day, until);
    const end = at < night ? night : dateOfMoment(day, "23:59:59");
    for (; at <= end && all.length < MOST_OF_ONE; at = addLength(at, length)) if (at > now) all.push(at);
  }
  return all;
}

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

/** For a habit that is not always at the same time, such as a prayer. Null for all others. */
type TimeOn = (item: TaskItem, day: string) => string | null;

function timesOf(item: TaskItem, now: Date, { sleep }: ReminderChoices, timeOn: TimeOn): (Date | null)[] {
  const { due, time, remind, repeat } = item.task;
  const again = againOf(remind);
  if (!again) return momentsOf(item, now).map(({ due: day, time: usual }) => reminderTime({ due: day, time: (day && timeOn(item, day)) ?? usual, remind }));
  if (!due) return [];
  if (isHabit(item) && repeat && !isByClock(repeat)) {
    // Who goes to bed later is reminded until then.
    const until = sleep.on && sleep.from > NIGHT ? sleep.from : NIGHT;
    // On the days that the habit is for, each from its time on.
    const days = [...new Set(momentsOf(item, now).map((m) => m.due!))];
    return days.flatMap((day) => againFrom({ due: day, time: timeOn(item, day) ?? time }, again, true, now, until).filter((at) => isoDay(at) === day)).sort((a, b) => a.getTime() - b.getTime()).slice(0, MOST_OF_ONE);
  }
  return againFrom({ due, time }, again, false, now);
}

/** @param more Others than those of tasks. */
export function remindersOf(items: TaskItem[], now = new Date(), choices = USUAL_CHOICES, more: ReminderItem[] = [], timeOn: TimeOn = () => null): ReminderItem[] {
  const { tasks, habits } = apart(items);
  return [...(choices.tasks ? tasks : []), ...(choices.habits ? habits : [])]
    .filter((item) => !item.done)
    .flatMap((item): ReminderItem[] => {
      const on = (at: Date) => ({ task: { ...item.task, time: timeOn(item, isoDay(at)) ?? item.task.time } });
      const times = timesOf(item, now, choices, timeOn).flatMap((time) => (time && isHabit(item) ? afterSleep(on(time), time, choices.sleep) : time)?.getTime() ?? []);
      // All of a night are one in the morning.
      return [...new Set(times)].filter((at) => at > now.getTime() - LATE_MS).map((at) => ({ at, title: item.title, path: item.path, feature: isHabit(item) ? "habits" : "tasks" }));
    })
    .concat(more)
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}
