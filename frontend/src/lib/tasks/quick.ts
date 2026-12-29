// Understands a task as it is typed: "Call Omar tomorrow 5pm ^10m !high #work ~Clients". A day or time can have an "@" before it.

import { addDays, addMonths, dateOf, isoDay, pad } from "@/lib/days";
import { EARLY, EARLY_WORDS, readEarly } from "./early";
import { type Priority, TAG } from "./format";
import { EVERY, firstDay, readRepeat } from "./repeat";

export interface Quick {
  title: string;
  due: string | null;
  time: string | null;
  priority: Priority;
  /** How long before: "^10m" or "^1h10m", or in words. */
  remind: string | null;
  /** "Every monday", also with an "@": see repeat.ts. */
  repeat: string | null;
  /** The list after "~". */
  list: string | null;
  /** What was understood, in the order of the text. */
  marks: Mark[];
}

export interface Mark {
  kind: "day" | "time" | "remind" | "repeat" | "priority" | "list" | "tag";
  from: number;
  to: number;
}

/** "^15m", "^1h10m" or "^1y3mo2d", or in words: "remind me 1 hour and 10 minutes before". */
const REMIND = new RegExp(String.raw`(?:^|\s)\^(${EARLY})(?=\s|$)|(?:,\s*|\band )?\bremind(?: me)? (${EARLY_WORDS}) (?:before|earlier)\b`, "i");
const REPEAT = new RegExp(String.raw`(@|\b)(${EVERY})(?: starting(?= ))?(?!\S*\w)`, "i");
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

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const PRIORITIES: Record<string, Priority> = { high: "high", "1": "high", "!!": "high", medium: "medium", "2": "medium", "!": "medium", low: "low", "3": "low" };

/** A day and month without a year is the next one that comes. */
function dayOfMonth(day: string, at: number, year: string | undefined, now: Date): Date | null {
  const date = new Date(Number(year ?? now.getFullYear()), at, Number(day));
  if (date.getMonth() !== at) return null;
  return !year && isoDay(date) < isoDay(now) ? new Date(date.getFullYear() + 1, at, Number(day)) : date;
}

const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
/** "1/2/2027" is in February. Only when there is no such month, the month was written first. */
function dayOfNumbers(m: RegExpExecArray, now: Date) {
  const [first, second] = [Number(m[1]), Number(m[2])];
  const [day, month] = second > 12 && first <= 12 ? [second, first] : [first, second];
  return month < 1 || month > 12 ? null : dayOfMonth(String(day), month - 1, m[3], now);
}

/** Short names of days are words, too ("sun cream"), so they need "on", "next" or "@" before them. */
const DATES: [RegExp, (m: RegExpExecArray, now: Date) => Date | null][] = [
  [/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))],
  [/(?<![\d/.])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?![\d/])/, dayOfNumbers],
  // Without a year, it could be anything: "1/2 cup".
  [/(?<=@)(\d{1,2})[/.](\d{1,2})(?![\d/.])/, dayOfNumbers],
  [/\b(?:the )?day after tomorrow\b/i, (_, now) => addDays(now, 2)],
  [/\b(?:today|tonight)\b(?!['’])/i, (_, now) => now],
  [/\b(?:tomorrow|tmr|tmrw)\b(?!['’])/i, (_, now) => addDays(now, 1)],
  [
    /\bin (\d{1,3}|an?|one|two|three) (day|week|month)s?\b/i,
    (m, now) => {
      const n = Number(m[1]) || { two: 2, three: 3 }[m[1].toLowerCase()] || 1;
      const unit = m[2].toLowerCase();
      return unit === "month" ? addMonths(now, n) : addDays(now, unit === "week" ? 7 * n : n);
    },
  ],
  [/\bnext week\b/i, (_, now) => addDays(now, 7)],
  [/\bnext month\b/i, (_, now) => addMonths(now, 1)],
  [
    /\b(?:(?:(on|this|next) |(?<=@))(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)|(?:(on|this|next) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b(?!['’])/i,
    (m, now) => {
      const wanted = WEEKDAYS.findIndex((d) => d.startsWith((m[2] ?? m[4]).toLowerCase().slice(0, 3)));
      // "Next Friday" is the one in the week that begins next Monday.
      if ((m[1] ?? m[3])?.toLowerCase() === "next") return addDays(now, 7 - ((now.getDay() + 6) % 7) + ((wanted + 6) % 7));
      return addDays(now, (wanted - now.getDay() + 7) % 7 || 7);
    },
  ],
  [new RegExp(String.raw`\b(?:on )?(\d{1,2})(?:st|nd|rd|th)? ${MONTH}\b(?: (\d{4})\b)?`, "i"), (m, now) => dayOfMonth(m[1], monthOf(m[2]), m[3], now)],
  [new RegExp(String.raw`\b(?:on )?${MONTH} (\d{1,2})(?:st|nd|rd|th)?\b(?!:)(?:,? (\d{4})\b)?`, "i"), (m, now) => dayOfMonth(m[2], monthOf(m[1]), m[3], now)],
];

const CLOCK = /(?:\b(?:at|by|on) )?\b(?:(1[0-2]|0?[1-9])(?::([0-5]\d))? ?([ap])\.?m\b\.?|([01]?\d|2[0-3]):([0-5]\d)(?![:\d]))/i;

/** Marks of tasks in a note, such as "📅 2026-12-30", are not words. */
const NOT_WORDS = /https?:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+|(?:📅|🗓|⏰|🔔|✅|➕|🛫|⏳|⌛|❌)\uFE0F?\s*[\w:-]+/gu;

interface Reading {
  /** The user said that it is not a date. */
  skipDate?: boolean;
  /** Those that can be named without a "~". */
  lists?: string[];
  /** In the text of a note, words are only words. A time beside a day with "@" counts, and the other way round. */
  symbolsOnly?: boolean;
}

export function parseQuick(input: string, now = new Date(), { skipDate = false, lists = [], symbolsOnly = false }: Reading = {}): Quick {
  // Addresses, also those of mail, are left alone. Everything stays as long as it was, so that the places are right.
  const addresses: string[] = [];
  let text = input.replace(NOT_WORDS, (a) => (addresses.push(a), "\0".repeat(a.length)));
  const marks: Mark[] = [];
  const cut = (kind: Mark["kind"], m: RegExpExecArray) => {
    let from = m.index + /^\s*/.exec(m[0])![0].length;
    const to = m.index + m[0].length;
    if (/(?:^|\s)@$/.test(text.slice(0, from))) from--;
    marks.push({ kind, from, to });
    text = text.slice(0, from) + " ".repeat(to - from) + text.slice(to);
  };

  const priority = symbolsOnly ? /(?:^|\s)!(high|medium|low|[123])(?=\s|$)/i.exec(text) : (/(?:^|\s)!(high|medium|low|[123]|!{1,2})(?=\s|$)/i.exec(text) ?? PRIORITY_WORDS.exec(text));
  if (priority) cut("priority", priority);
  const list = /(?:^|\s)~(?:"([^"]+)"|([\p{L}\p{N}_-]+))(?=\s|$)/u.exec(text);
  if (list) cut("list", list);
  const said = list || symbolsOnly ? null : listInWords(text, lists);
  if (said) cut("list", said.m);

  const early = REMIND.exec(text);
  const isEarly = early && (!symbolsOnly || early[1]);
  if (isEarly) cut("remind", early);

  const every = skipDate ? null : REPEAT.exec(text);
  const repeat = every && (!symbolsOnly || every[1]) ? readRepeat(every[2]) : null;
  // Before the days: "every friday" is not only the next one.
  if (repeat) cut("repeat", every!);

  let due: Date | null = null;
  let time: string | null = null;
  if (!skipDate) {
    const isMarked = (m: RegExpExecArray) => /(?:^|\s)@$/.test(text.slice(0, m.index));
    const days = DATES.flatMap(([pattern, read]) => {
      const m = pattern.exec(text);
      const date = m && read(m, now);
      return m && date && !Number.isNaN(date.getTime()) ? [{ m, date }] : [];
    });
    const first = CLOCK.exec(text);
    const hasSign = !symbolsOnly || !!repeat || (first && isMarked(first)) || days.some((d) => isMarked(d.m));
    // The one with an "@" is meant, whatever else is in the sentence.
    const day = hasSign ? (days.find((d) => isMarked(d.m)) ?? days[0]) : undefined;
    if (day) {
      due = day.date;
      cut("day", day.m);
    }
    // Looked for again: the "5" of "jan 5 pm" is taken now.
    const clock = hasSign ? CLOCK.exec(text) : null;
    if (clock) {
      const [, hour, minutes, half, hour24, minutes24] = clock;
      const hours = hour ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour24);
      time = `${pad(hours)}:${minutes ?? minutes24 ?? "00"}`;
      cut("time", clock);
      if (repeat) due ??= dateOf(firstDay(repeat, time, now));
      // Only a time: the next time that it is this late.
      due ??= time > `${pad(now.getHours())}:${pad(now.getMinutes())}` ? now : addDays(now, 1);
    }
    if (repeat) due ??= dateOf(firstDay(repeat, time, now));
  }
  for (const m of text.matchAll(TAG)) marks.push({ kind: "tag", from: m.index + m[0].indexOf("#"), to: m.index + m[0].length });
  return {
    title: text.replace(/\0+/g, () => addresses.shift()!).replace(/\s+/g, " ").trim(),
    due: due && isoDay(due),
    time,
    priority: priority ? PRIORITIES[priority[1].toLowerCase()] : null,
    repeat,
    remind: isEarly ? readEarly(early[1] ?? early[2]) : null,
    list: list ? (list[1] ?? list[2]) : (said?.list ?? null),
    marks: marks.sort((a, b) => a.from - b.from),
  };
}

/** The tasks in several lines that were pasted, without their bullets and boxes. */
export const taskLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*+•]|\d+[.)])\s+)?(?:\[[ xX/]\]\s+)?/, "").trim())
    .filter(Boolean);
