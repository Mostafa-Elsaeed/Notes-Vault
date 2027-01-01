// Understands a task as it is typed: "Call Omar tomorrow 5pm ^10m !high #work ~Clients". A day or time can have an "@" before it.

import { addDays, dateOf, isoDay, pad } from "@/lib/days";
import { clockIn, daysIn } from "./dayWords";
import { againOf, EARLY, EARLY_WORDS, readEarly } from "./early";
import { type Field, type FieldKind, fieldsIn } from "./fields";
import type { Priority } from "./format";
import { key } from "@/lib/vault/paths";
import { type Status, statusIn } from "./lines";
import { EVERY, firstMoment, isByClock, MORNING, readRepeat, readShort, REPEAT_SHORT } from "./repeat";
import { type Mark, TypedText } from "./typedText";

export interface Quick {
  title: string;
  due: string | null;
  time: string | null;
  priority: Priority;
  /** How long before: "^10m" or "^1h10m", or again and again: "^every:15m". Also in words. */
  remind: string | null;
  /** "*monday", or in words: "every monday". See repeat.ts. */
  repeat: string | null;
  /** After "%". */
  status: Status | null;
  /** The list after "~". */
  list: string | null;
  /** What was understood, in the order of the text. */
  marks: Mark[];
}

/** "^15m", "^1h10m" or "^1y3mo2d", or in words: "remind me 1 hour and 10 minutes before" and "remind me every 15 minutes". */
const REMIND = new RegExp(String.raw`(?:^|\s)\^(${EARLY})(?=\s|$)|(?:,\s*|\band )?\bremind(?: me)? (?:(${EARLY_WORDS}) (?:before|earlier)|(every ${EARLY_WORDS}))\b`, "i");
const PRIORITIES: Record<string, Priority> = { high: "high", "1": "high", "!!": "high", medium: "medium", "2": "medium", "!": "medium", low: "low", "3": "low" };
const REPEAT = new RegExp(String.raw`(@|\b)(${EVERY})(?: starting(?= ))?(?!\S*\w)`, "i");
/** "*daily", "*2w" or "*monday". Words between two stars are only in italics: "*every day*". */
const REPEAT_SIGN = new RegExp(String.raw`(?:^|\s)\*(?:Repeat:\s?)?(${REPEAT_SHORT})(?!\S*\w)(?!\*|[^*]*[^\s*]\*(?!\w))`, "i");
/** As it is said: "and this is high priority". */
const PRIORITY_WORDS = /(?:,\s*|\band )?(?:\b(?:this is|it is|with) )?\b(high|medium|low) priority\b/i;

/** "in Home list", only for a list that is there: "in the guest list" can be a part of any task. */
function listInWords(text: string, lists: string[]) {
  for (const list of lists) {
    // An emoji at the start of a name is not said.
    const said = list.replace(/^[^\p{L}\p{N}]+/u, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = said && new RegExp(String.raw`(?:,\s*|\band )?\bin (?:the |my )?${said} list(?![\p{L}\p{N}])`, "iu").exec(text);
    if (m) return { m, list };
  }
  return null;
}

interface Reading {
  /** The user said that it is not a date. */
  skipDate?: boolean;
  /** Those that can be named without a "~". */
  lists?: string[];
  /** The names of the vault's own ones, which can be written without "Status:". */
  statuses?: string[];
  /** In the text of a note, words are only words. A time beside a day with "@" counts, and the other way round. */
  symbolsOnly?: boolean;
}

type Named = Partial<Record<FieldKind, string>>;
/** What all steps need. Each takes what it understands out of the text, so their order matters. */
interface Step {
  text: TypedText;
  /** What is written with its name, which counts before all else. */
  named: Named;
  now: Date;
  reading: Required<Reading>;
}

/** When it was done and how long it took are not for a new task. When something is said twice, the first one counts. */
function namedFields(input: string, skipDate: boolean): Field[] {
  const kinds = new Set<FieldKind>(skipDate ? ["done", "spent", "day", "time", "repeat"] : ["done", "spent"]);
  return fieldsIn(input).filter(({ kind }) => !kinds.has(kind) && kinds.add(kind));
}

function readStatus({ text, named, reading }: Step): Status | null {
  if (named.status) return named.status;
  const usual = text.find(/(?:^|\s)%(to ?do|doing|done)(?=[\s,]|$)/i);
  if (usual) {
    text.take("status", usual);
    return statusIn(usual[1]);
  }
  const m = text.find(/(?:^|\s)%(?:"([^"]+)"|([\p{L}\p{N}_-]+))(?=[\s,]|$)/u);
  const own = m && reading.statuses.find((s) => key(s) === key(m[1] ?? m[2]));
  if (!own) return null;
  text.take("status", m);
  return own;
}

function readPriority({ text, named, reading }: Step): Priority {
  if (named.priority) return named.priority as Priority;
  const m = reading.symbolsOnly ? text.find(/(?:^|\s)!(high|medium|low|[123])(?=\s|$)/i) : (text.find(/(?:^|\s)!(high|medium|low|[123]|!{1,2})(?=\s|$)/i) ?? text.find(PRIORITY_WORDS));
  if (!m) return null;
  text.take("priority", m);
  return PRIORITIES[m[1].toLowerCase()];
}

function readList({ text, named, reading }: Step): string | null {
  if (named.list) return named.list;
  const m = text.find(/(?:^|\s)~(?:"([^"]+)"|([\p{L}\p{N}_-]+))(?=\s|$)/u);
  if (m) {
    text.take("list", m);
    return m[1] ?? m[2];
  }
  const said = reading.symbolsOnly ? null : listInWords(text.rest, reading.lists);
  if (!said) return null;
  text.take("list", said.m);
  return said.list;
}

function readRemind({ text, named, reading }: Step): string | null {
  if (named.remind) return named.remind;
  const m = text.find(REMIND);
  if (!m || (reading.symbolsOnly && !m[1])) return null;
  text.take("remind", m);
  return readEarly(m[1] ?? m[2] ?? m[3]);
}

function readRule({ text, named, reading }: Step): string | null {
  if (named.repeat) return named.repeat;
  const signed = text.find(REPEAT_SIGN);
  const short = signed && readShort(signed[1]);
  if (short) {
    text.take("repeat", signed);
    return short;
  }
  if (reading.skipDate) return null;
  // Before there was a "*", it was written with an "@".
  const m = text.find(REPEAT);
  const rule = m && (!reading.symbolsOnly || m[1]) ? readRepeat(m[2]) : null;
  if (rule) text.take("repeat", m!);
  return rule;
}

interface When {
  due: Date | null;
  time: string | null;
}
function readWhen({ text, named, now, reading }: Step, repeat: string | null): When {
  let due = named.day ? dateOf(named.day) : null;
  let time = named.time ?? null;
  if (reading.skipDate) return { due, time };
  const days = due ? [] : daysIn(text.rest, now);
  const first = clockIn(text.rest);
  const hasSign = !reading.symbolsOnly || !!repeat || !!due || !!time || (first && text.isMarked(first.m)) || days.some((d) => text.isMarked(d.m));
  if (!hasSign) return { due, time };
  // The one with an "@" is meant, whatever else is in the sentence.
  const day = days.find((d) => text.isMarked(d.m)) ?? days[0];
  if (day) {
    due = day.value;
    text.take("day", day.m);
  }
  // Looked for again: the "5" of "jan 5 pm" is taken now.
  const clock = time ? null : clockIn(text.rest);
  if (clock) {
    time = clock.value;
    text.take("time", clock.m);
  }
  return { due, time };
}

const begin = (rule: string, time: string | null, now: Date): When => {
  const first = firstMoment(rule, time, now);
  return { due: dateOf(first.due), time: first.time };
};
/** The day and time that nobody wrote, and that follow from the rest. */
function completed({ due, time }: When, repeat: string | null, remind: string | null, now: Date): When {
  if (repeat && (!due || (isByClock(repeat) && !time && isoDay(due) === isoDay(now)))) ({ due, time } = begin(repeat, time, now));
  const again = againOf(remind);
  // Without a day, it begins now.
  if (again && !due && !time) ({ due, time } = begin(again, null, now));
  // It needs a time to count from.
  if (repeat && isByClock(repeat)) time ??= MORNING;
  // Only a time: the next time that it is this late.
  if (time) due ??= time > `${pad(now.getHours())}:${pad(now.getMinutes())}` ? now : addDays(now, 1);
  return { due, time };
}

export function parseQuick(input: string, now = new Date(), { skipDate = false, lists = [], statuses = [], symbolsOnly = false }: Reading = {}): Quick {
  const fields = namedFields(input, skipDate);
  const text = new TypedText(input, fields);
  const step: Step = { text, now, named: Object.fromEntries(fields.map((f) => [f.kind, f.value])), reading: { skipDate, lists, statuses, symbolsOnly } };
  const status = readStatus(step);
  const priority = readPriority(step);
  const list = readList(step);
  const remind = readRemind(step);
  // Before the days: "every friday" is not only the next one.
  const repeat = readRule(step);
  const { due, time } = completed(readWhen(step, repeat), repeat, remind, now);
  return { title: text.title, due: due && isoDay(due), time, priority, repeat, remind, status, list, marks: text.marks };
}

/** The tasks in several lines that were pasted, without their bullets and boxes. */
export const taskLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*+•]|\d+[.)])\s+)?(?:\[[ xX/]\]\s+)?/, "").trim())
    .filter(Boolean);
