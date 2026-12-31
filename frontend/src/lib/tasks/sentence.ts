// What a new task will be, in plain words: so that someone who writes symbols sees whether they were understood as they were meant.

import { clockLabel, showTime } from "@/lib/clock";
import { dateOf, dayLabel, isoDay, pad } from "@/lib/days";
import { AT_ITS_TIME, againOf } from "./early";
import { stripTags, tagsOf } from "./format";
import { INBOX, listName } from "./lists";
import { headOf } from "./note";
import type { Quick } from "./quick";
import { reminderTime } from "./reminders";
import { isByClock, MORNING, repeatLabel } from "./repeat";
import { remindLabel } from "./suggest";
import type { Mark } from "./typedText";

export interface Planned extends Pick<Quick, "title" | "due" | "time" | "remind" | "repeat" | "priority" | "list"> {
  /** The name of its status, when it is worth saying. */
  status?: string | null;
  isNewList?: boolean;
  isHabit?: boolean;
}

/** For the screen, or for a file: that is read on other days, and with other settings, so nothing in it depends on them. */
interface Style {
  now: Date;
  inFile: boolean;
}
const clockOf = (time: string, { inFile }: Style) => (inFile ? clockLabel(time, true) : showTime(time));

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const small = (text: string) => text[0].toLowerCase() + text.slice(1);
const and = (words: string[]) => [words.slice(0, -1).join(", "), words.at(-1)].filter(Boolean).join(" and ");

/** "today", or "on Saturday, January 30, 2027": the whole day, because a wrong month is easy to miss in a short one. */
function onDay(day: string, { now, inFile }: Style) {
  const near = dayLabel(day, now);
  if (!inFile && ["Yesterday", "Today", "Tomorrow"].includes(near)) return small(near);
  const date = dateOf(day);
  return `on ${date.toLocaleDateString(inFile ? "en-US" : undefined, { weekday: "long", day: "numeric", month: "long", ...((inFile || date.getFullYear() !== now.getFullYear()) && { year: "numeric" }) })}`;
}

function often(repeat: string) {
  const said = small(repeatLabel(repeat));
  return said.endsWith(" when done") ? `${said.slice(0, -" when done".length)}, counted from when it is done` : said;
}

function when({ due, time, repeat, isHabit }: Planned, style: Style) {
  const at = time ? ` at ${clockOf(time, style)}` : "";
  if (!due) return repeat ? `${often(repeat)}${at}` : `without a day${at}`;
  // A habit has another first day each time it is done.
  if (style.inFile && isHabit && repeat) return `${often(repeat)}${at}`;
  const day = onDay(due, style);
  if (!repeat) return `${day}${at}`;
  if (isByClock(repeat)) return `${often(repeat)}, starting ${day}${at}`;
  return isHabit ? `${often(repeat)}${at}, starting ${day}` : `${day}${at}, then ${often(repeat)}`;
}

function reminder(task: Planned, style: Style) {
  const { due, time, remind } = task;
  if (!due || (!time && remind === null)) return "No reminder.";
  if (againOf(remind)) return `Reminds you ${small(remindLabel(remind!, !!time))}, from ${clockOf(time ?? MORNING, style)}.`;
  const at = reminderTime(task);
  if (!at) return "No reminder.";
  const clock = clockOf(`${pad(at.getHours())}:${pad(at.getMinutes())}`, style);
  const early = remind ?? AT_ITS_TIME;
  const how = early === AT_ITS_TIME ? (time ? "at its time" : `on the day at ${clock}`) : `${small(remindLabel(early, !!time))}${style.inFile && task.isHabit ? "" : `: ${onDay(isoDay(at), style)} at ${clock}`}`;
  if (style.inFile || at >= style.now) return `Reminds you ${how}.`;
  return `${task.repeat ? "The first reminder" : "Its reminder"} would be ${how}, and that has already passed.`;
}

/** "“Call Omar” tomorrow at 7:00 PM, then every month. Reminds you 10 minutes before: tomorrow at 6:50 PM. High priority." */
export function sentenceOf(task: Planned, now = new Date(), inFile = false): string {
  const style = { now, inFile };
  const name = stripTags(task.title);
  const list = task.list && listName(task.list) !== INBOX ? listName(task.list) : null;
  const tags = tagsOf(task.title).map((tag) => `#${tag}`);
  const place = [
    list && `in the ${task.isNewList ? "new " : ""}${task.isHabit ? "routine" : "list"} “${list}”`,
    tags.length > 0 && `with ${and(tags)}`,
  ].filter(Boolean).join(", ");
  return [
    name ? `“${name}” ${when(task, style)}.` : `${capital(when(task, style))}.`,
    reminder(task, style),
    task.priority && `${capital(task.priority)} priority.`,
    task.status && `Status: ${task.status}.`,
    place && `${capital(place)}.`,
  ].filter(Boolean).join(" ");
}

/** The same for the note of a task, whose name is above it already. Null for a note that is no task. */
export function noteSentence(source: string, isHabit: boolean, now = new Date()): string | null {
  const head = headOf(source, now);
  if (!head) return null;
  if (head.status === "done" && !head.repeat) return head.finished ? `Done ${onDay(head.finished, { now, inFile: false })}.` : "Done.";
  const status = head.status === "todo" || head.status === "done" || isHabit ? null : head.status;
  return sentenceOf({ ...head, title: head.tags.map((tag) => `#${tag}`).join(" "), status, isHabit }, now);
}

/** What begins with a symbol and was not understood, so that it stays in the name. @param typing Where one is still being written. */
export function notUnderstood(text: string, marks: Mark[], typing: number | null): string[] {
  return [...text.matchAll(/(?<![^\s])[@^*!%~][^\s@^*!%~]\S*/g)]
    .filter((m) => m.index !== typing && !/^\*[^*]+\*/.test(text.slice(m.index)) && !marks.some((k) => m.index < k.to && m.index + m[0].length > k.from))
    .map((m) => m[0]);
}
