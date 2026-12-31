// A task that is a note of its own. Its name is the task, and the first line says the rest in plain words:
// "!Priority:High, %Status:Todo, @Date:01/01/2027, @Time:3:00pm, ~List:Home #work". Words are understood, too: "To do, high priority,
// remind me at 3 pm 1/1/2027". What is below that line is room for details.

import { FRONTMATTER } from "@/lib/ai";
import { isoDay } from "@/lib/days";
import { AT_ITS_TIME } from "./early";
import { plain, type Priority, TAG, tagsOf, type Task, withoutTags } from "./format";
import { key } from "@/lib/vault/paths";
import { type Status, tasksOf } from "./lines";
import { isHabitList, listName } from "./lists";
import { hasOnlyDoneDays } from "./doneDays";
import { SIGNS, takeFields, writeFields } from "./fields";
import { parseQuick } from "./quick";
import { EVERY } from "./repeat";

export interface Head {
  status: Status;
  due: string | null;
  time: string | null;
  priority: Priority;
  remind: string | null;
  repeat: string | null;
  finished: string | null;
  spent?: string;
  /** As it is written there; the folder of the note decides. Null in a line that is only words. */
  list: string | null;
  tags: string[];
}

const DONE = /\b(?:done|finished|completed)\b(?: on (\d{4}-\d{2}-\d{2}))?/i;
const DOING = /\b(?:doing|in progress|started)\b/i;
const TODO = /\b(?:to[- ]?do|not started)\b/i;
const LEVELS: [RegExp, Priority][] = [
  [/\bhigh(?:est)? priority\b|\bpriority:? (?:is )?high(?:est)?\b|\b(?:very )?(?:urgent|important)\b/i, "high"],
  [/\b(?:medium|normal) priority\b|\bpriority:? (?:is )?(?:medium|normal)\b/i, "medium"],
  [/\blow(?:est)? priority\b|\bpriority:? (?:is )?low(?:est)?\b/i, "low"],
  [/\bno priority\b/i, null],
];
const REPEAT = new RegExp(String.raw`\b(${EVERY})`, "i");
const REMIND = /\bremind(?:er)?\b/i;
/** Words that say nothing by themselves. */
const SMALL_WORDS = /\b(?:remind(?:er)?|repeats?|me|with|of|about|it|this|at|on|by|for|due|date|day|time|status|task|is|and|the|a|to|please)\b/gi;
/** "@Date:" while nothing is behind it yet. */
const OPEN = new RegExp(String.raw`(?<![^\s,])[${SIGNS}](?:Priority|Status|Date|Day|Time|Reminder|Remind|Repeat|Done|Spent|List):(?=\s*(?:,|$|\s[${SIGNS}#]))`, "gi");
const LONGEST = 400;

interface Understood extends Head {
  /** It has a word for a task, and not only a day. */
  isSure: boolean;
}

/** Null unless every word of the line is understood: then it is a sentence of a note, and not about a task. */
function understand(line: string, now: Date): Understood | null {
  if (!line.trim() || line.length > LONGEST || /^\s*(?:#{1,6}\s|>|[-*+]\s*\[)/.test(line)) return null;
  const { values, rest: words } = takeFields(line, ["priority", "status", "day", "time", "remind", "repeat", "done", "spent", "list"]);
  const isNamed = Object.keys(values).length > 0;
  let rest = words.replace(/^\s*[-*+]\s+/, "").replace(TAG, " ");
  if (isNamed) rest = rest.replace(OPEN, " ");
  const take = (what: RegExp) => {
    const m = what.exec(rest);
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return m;
  };
  // First: "every 2 days when done" does not say that it is done.
  const every = take(REPEAT)?.[1] ?? "";
  const done = take(DONE);
  const doing = take(DOING);
  const todo = take(TODO);
  const level = LEVELS.find(([words]) => take(words));
  const quick = parseQuick([rest, every, writeFields({ day: values.day, time: values.time, remind: values.remind, repeat: values.repeat })].join(" "), now);
  if (quick.title.replace(SMALL_WORDS, " ").replace(/[\s,.;:&!–-]+/g, "")) return null;
  const isSure = !!(isNamed || done || doing || todo || level || quick.priority || quick.remind !== null || REMIND.test(line));
  // Whoever asks for a reminder on a day wants one, and with a time there is one anyway.
  const said = values.remind ?? quick.remind;
  // At its time is when it reminds anyway.
  const early = said === AT_ITS_TIME && quick.time ? null : said;
  const remind = quick.due ? (early ?? (REMIND.test(line) && !quick.time ? AT_ITS_TIME : null)) : null;
  if (!isSure && !quick.due) return null;
  const status = (values.status as Status | undefined) ?? quick.status ?? (done ? "done" : doing ? "doing" : "todo");
  const priority = (values.priority as Priority | undefined) ?? (level ? level[1] : quick.priority);
  return { status, due: quick.due, time: quick.time, priority, remind, repeat: quick.repeat, finished: values.done ?? done?.[1] ?? null, ...(values.spent && { spent: values.spent }), list: values.list ?? quick.list, tags: tagsOf(line), isSure };
}

interface Parts {
  /** The properties and the empty lines at the top. */
  before: string;
  line: string;
  /** What comes after the line, with its line break. */
  after: string;
}

export function partsOf(source: string): Parts {
  const top = FRONTMATTER.exec(source)?.[0].length ?? 0;
  const start = top + /^(?:[ \t]*\r?\n)*/.exec(source.slice(top))![0].length;
  const end = source.slice(start).search(/\r?\n|$/) + start;
  return { before: source.slice(0, start), line: source.slice(start, end), after: source.slice(end) };
}

/** The days on which a task was done are not written by hand, and not shown as text. @returns Where they end, or 0. */
export function hiddenDays(source: string): number {
  const { before } = partsOf(source);
  return hasOnlyDoneDays(before) ? before.length : 0;
}
/** The first place for the text of a task, below its line. */
export function startOf(source: string): number {
  if (!headOf(source, new Date())) return 0;
  const { before, line, after } = partsOf(source);
  return before.length + line.length + (/^\r?\n(?:[ \t]*\r?\n)?/.exec(after)?.[0].length ?? 0);
}

/** What a note says about the task it is, or null for a list or any other note. @param now What "tomorrow" is counted from. */
export function headOf(source: string, now: Date): (Head & { line: string }) | null {
  const { line, after } = partsOf(source);
  const found = understand(line, now);
  // A list can begin with a day.
  if (!found || (!found.isSure && tasksOf(after).length)) return null;
  const { status, due, time, priority, remind, repeat, finished, spent, list, tags } = found;
  return { status, due, time, priority, remind, repeat, finished, ...(spent && { spent }), list, tags, line };
}

/** A habit is done on days, so its status says nothing. @param head Its list can be one of the habits. */
export const writeHead = ({ status, due, time, priority, remind, repeat, finished, spent, list, tags }: Head): string =>
  [writeFields({ status: isHabitList(list) && status === "todo" ? null : status, day: due, time, priority, remind, repeat, done: finished, spent, list: list && listName(list) }), ...tags.map((t) => `#${t}`)].join(" ");

/** The task that a note with this name is. */
export const taskOf = (name: string, { due, time, priority, remind, repeat, finished, spent, tags }: Omit<Head, "list">): Task => ({
  body: [name, ...tags.map((t) => `#${t}`)].join(" "),
  due,
  time,
  priority,
  remind,
  repeat,
  finished,
  ...(spent && { spent }),
  inText: false,
  other: [],
  block: null,
});

export const headFor = (task: Pick<Task, "body" | "due" | "time" | "priority"> & Partial<Task>, status: Status, list: string | null = null): Head => ({
  status,
  due: task.due,
  time: task.due ? task.time : null,
  priority: task.priority,
  // At its time is when it reminds anyway.
  remind: task.due && !(task.time && task.remind === AT_ITS_TIME) ? (task.remind ?? null) : null,
  repeat: task.repeat ?? null,
  finished: status === "done" ? (task.finished ?? null) : null,
  ...(task.spent && { spent: task.spent }),
  list,
  tags: tagsOf(task.body),
});

interface Change {
  task: Task;
  status: Status;
}
/**
 * Null when the note is no task any more. The line stays as it was written when nothing about the task changes.
 * @param list Where the note is. It is only written into a line of words when that is changed anyway.
 */
export function changeHead(source: string, name: string, now: Date, change: (task: Task, status: Status) => Change, list?: string): string | null {
  const head = headOf(source, now);
  if (!head) return null;
  const next = change(taskOf(name, head), head.status);
  const is = headFor(next.task, next.status, head.list);
  const isSame = JSON.stringify({ ...is, line: head.line }) === JSON.stringify(head) && (!list || !head.list || key(listName(list)) === key(head.list));
  return isSame ? source : withLine(source, writeHead({ ...is, list: list ?? head.list }));
}
/** With another first line. */
export function withLine(source: string, line: string) {
  const { before, after } = partsOf(source);
  return before + line + after;
}

export const detailsOf = (source: string) => partsOf(source).after.trim();

/** The boxes at the end of the details are shown as parts of the task, and not as text. */
export function splitParts(details: string): { text: string; parts: string } {
  const lines = details.split("\n");
  let from = lines.length;
  for (let i = from - 1; i >= 0; i--) {
    if (/^[-*+]\s+\[[ xX/]\]\s/.test(lines[i])) from = i;
    else if (/^\S/.test(lines[i])) break;
  }
  return { text: lines.slice(0, from).join("\n").trimEnd(), parts: lines.slice(from).join("\n") };
}
export const joinParts = (text: string, parts: string) => [text.trimEnd(), parts].filter(Boolean).join("\n\n");

/** @param written When the line was written. Saving the note is not writing it again, so "tomorrow" becomes a date. */
export function withDetails(source: string, details: string, written?: Date) {
  const { before, line } = partsOf(source);
  return `${before}${(written && pinDay(line, written)) || line}\n${details.trim() ? `\n${details.trim()}\n` : ""}`;
}

const LONGEST_NAME = 100;
/** A name for the file, without what a file cannot have in it. */
export function nameFor(body: string): string {
  const name = plain(withoutTags(body))
    .replace(/[/\\|:]+/g, " - ")
    .replace(/[*"<>?[\]#^]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "");
  if (name.length <= LONGEST_NAME) return name || "Task";
  return name.slice(0, LONGEST_NAME).replace(/\s+\S*$/, "").trim();
}

/** The whole note for a new task. What does not fit into its name comes first in the details. */
export function noteFor(task: Parameters<typeof headFor>[0], status: Status, details = "", list: string | null = null): { name: string; text: string } {
  const name = nameFor(task.body);
  const full = withoutTags(task.body);
  return { name, text: withDetails(writeHead(headFor(task, status, list)), [full !== name && !details.includes(full) && full, details.trim()].filter(Boolean).join("\n\n")) };
}

/** The line with "tomorrow" or "friday" as a date, which stays right on the next day; null when there is nothing to change. */
export function pinDay(line: string, now: Date): string | null {
  const head = understand(line, now);
  if (!head?.due) return null;
  const { marks } = parseQuick(line, now);
  const day = marks.find((m) => m.kind === "day");
  const time = marks.find((m) => m.kind === "time");
  const repeat = marks.find((m) => m.kind === "repeat");
  const written = day && line.slice(day.from, day.to);
  if (written ? /\b\d{4}\b/.test(written) : !time && !repeat) return null;
  const place = (day ?? time ?? repeat)!;
  const at = day ?? { from: place.from, to: place.from };
  return `${line.slice(0, at.from)}${/^on\b/i.test(written ?? "") ? "on " : ""}${isoDay(new Date(`${head.due}T00:00`))}${day ? "" : " "}${line.slice(at.to)}`;
}
