// What can follow a symbol in the field for a new task: "@" a day or time, "^" a reminder, "*" how often, "!" a priority, "%" a status, "~" a list, "#" a tag.

import { writeField } from "./fields";
import { isOwnStatus } from "./lines";
import { type StatusLook, STATUSES } from "./statuses";
import { dayLabel, isoDay } from "@/lib/days";
import { againOf, AT_ITS_TIME, beforeLabel, endings, readEarly } from "./early";
import { endings as lengthEndings, sayEvery } from "./length";
import { parseQuick, type Quick } from "./quick";
import type { Mark } from "./typedText";
import { showTime } from "@/lib/clock";
import { readRepeat, repeatLabel, writeShort } from "./repeat";

export const SYMBOLS = ["@", "^", "*", "!", "%", "~", "#"] as const;
export type Symbol = (typeof SYMBOLS)[number];

export interface Typed {
  symbol: Symbol;
  /** Where the symbol is. */
  from: number;
  /** What is after it, up to the cursor. */
  query: string;
}

/** The symbol that is being written at the cursor. Days and lists can have spaces, so those do not end it. */
export function symbolAt(text: string, cursor: number): Typed | null {
  const m = /(?:^|\s)([@^*!%~#])((?:(?!\s[@^*!%~#]).)*)$/u.exec(text.slice(0, cursor));
  if (!m || /^\s/.test(m[2])) return null;
  return { symbol: m[1] as Symbol, from: cursor - m[2].length - 1, query: m[2] };
}

export interface Suggestion {
  kind: Mark["kind"];
  title: string;
  note?: string;
  /** Takes the place of the symbol and what is after it. */
  insert: string;
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const TIMES = ["9:00", "12:00", "15:00", "18:00", "21:00"];
export const REMINDERS = ["0m", "5m", "10m", "15m", "20m", "30m", "1h", "2h", "1d", "2d", "1w", "1mo"];
/** For those that come again and again until the task is done. */
export const AGAIN = ["5m", "10m", "15m", "30m", "1h", "2h"];
const PRIORITIES = [
  { word: "high", kind: "priority" as const },
  { word: "medium", kind: "priority" as const },
  { word: "low", kind: "priority" as const },
];

/** The full hours of a day; of today only those that are still to come. */
function hoursOf(isToday: boolean, now: Date): string[] {
  const hours = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => `${from + i}:00`);
  const left = isToday ? hours(now.getHours() + 1, 24) : [];
  return left.length ? left : hours(7, 23);
}

/** The usual ones, as they are kept. */
export const REPEATS = ["30m", "1h", "every day", "every weekday", "every week", "every month", "every year"];
function repeats(query: string): string[] {
  // "Every 1h30" can go on, too.
  const lengths = lengthEndings(query.replace(/^every /, "")) ?? [];
  const n = /^every (\d{1,3})$/.exec(query)?.[1];
  if (!n && lengths.length) return lengths.map((l) => `every ${l}`);
  if (n) return ["minutes", "hours"].map((unit) => `every ${n} ${unit}`).concat(["days", "weeks", "months"].flatMap((unit) => [`every ${n} ${unit}`, `every ${n} ${unit} when done`]));
  return [...REPEATS.filter((r) => r.startsWith("every")), "every hour", "every 30 minutes", ...WEEKDAYS.map((d) => `every ${d}`), "every weekend", "every 2 days", "every 2 weeks", "every 3 days when done"];
}

/** Days and times, for what is typed so far. */
function moments(query: string, now: Date): { word: string; kind: "day" | "time" }[] {
  const days = (words: string[]) => words.map((word) => ({ word, kind: "day" as const }));
  const times = (words: string[]) => words.map((word) => ({ word, kind: "time" as const }));
  if (/^\d{1,2}$/.test(query)) {
    const n = Number(query);
    return [...times(n >= 1 && n <= 12 ? [`${n}am`, `${n}pm`] : n < 24 ? [`${n}:00`] : []), ...days(n ? [`in ${n} days`] : [])];
  }
  if (/^in\b/.test(query)) {
    const n = /^in (\d+)/.exec(query)?.[1];
    return days(n ? ["days", "weeks", "months"].map((unit) => `in ${n} ${unit}`) : ["in 2 days", "in 3 days", "in 2 weeks", "in 3 months"]);
  }
  // From the day after tomorrow on: the first two have better names.
  const week = [2, 3, 4, 5, 6].map((n) => WEEKDAYS[(now.getDay() + n) % 7]);
  const all = ["today", "tomorrow", ...week, "next week", "next month"];
  const others = query ? WEEKDAYS.flatMap((d) => [d, `next ${d}`]).filter((d) => !all.includes(d)) : [];
  return [...days([...all, ...others]), ...times(TIMES)];
}

/** Those that start with it, then those with a later word that does. None when it is there completely. */
function matching<T extends { word: string }>(options: T[], query: string): T[] {
  const typed = query.toLowerCase();
  const has = (test: (word: string) => boolean) => options.filter((o) => test(o.word.toLowerCase()));
  if (has((w) => w === typed).length) return [];
  const starts = has((w) => w.startsWith(typed));
  return [...starts, ...has((w) => [...w].some((_, i) => i > 0 && /[\s/_-]/.test(w[i - 1]) && w.startsWith(typed, i))).filter((o) => !starts.includes(o))];
}

const againLabel = (length: string) => `Every ${sayEvery(length)} until done`;
/** Without a time, a reminder comes in the morning. */
export const remindLabel = (early: string, hasTime: boolean) => (againOf(early) ? againLabel(againOf(early)!) : early !== AT_ITS_TIME ? beforeLabel(early) : hasTime ? "At its time" : "On the day");

const MOST = 12;

interface Around {
  quick: Quick;
  lists: string[];
  tags: string[];
  statuses?: StatusLook[];
  /** Only days or only times after an "@". */
  only?: "day" | "time";
  now?: Date;
}

/** After a "*": what is typed, with or without "every" and its name, "*Repeat:". */
function suggestRepeats(typed: string, now: Date): Suggestion[] {
  const said = typed.replace(/^repeat:\s?/i, "").toLowerCase();
  const query = /^ev?e?r?y?$/.test(said) ? "every" : said.startsWith("every ") ? said : `every ${said}`;
  const rules = repeats(query.trimEnd()).map((word) => ({ word, short: writeShort(word) }));
  // "Daily" is found by its name, too.
  const byName = rules.filter(({ short }) => said && short.startsWith(`*${said}`));
  if (byName.some(({ short }) => short === `*${said}`)) return [];
  const found = matching(rules, query.trimEnd() === "every" ? "every " : query);
  return [...new Set([...found, ...byName])].map(({ word, short }) => {
    const { due } = parseQuick(short, now);
    return { kind: "repeat", title: repeatLabel(readRepeat(word)!), note: due ? `${short} · ${dayLabel(due, now)}` : short, insert: short };
  });
}

/** "@Date:tom" is "@tom", but only for days. */
function unnamed(typed: string, only: Around["only"]) {
  const [, name, query] = /^(\p{L}+):\s?(.*)$/u.exec(typed) ?? [];
  if (!name) return { query: typed, only };
  return { query, only: /^(?:date|day)$/i.test(name) ? ("day" as const) : /^time$/i.test(name) ? ("time" as const) : only };
}

export function suggest({ symbol, from, query: typed }: Typed, { quick, lists, tags, statuses = STATUSES, only: asked, now = new Date() }: Around): Suggestion[] {
  // It was written with an "@" before.
  if (symbol === "*" || (symbol === "@" && !asked && /^(?:ev|repeat:)/i.test(typed))) return quick.marks.some((m) => m.kind === "repeat" && m.from !== from) ? [] : suggestRepeats(typed, now);
  const { query, only } = unnamed(typed, asked);
  if (symbol === "%") {
    const words = statuses.map(({ value, label }) => ({ word: value, title: label }));
    return matching(words, query.replace(/^"/, "")).map(({ word, title }) => ({ kind: "status", title, insert: isOwnStatus(word) ? writeField("status", word) : `%${word}` }));
  }
  if (symbol === "!") return matching(PRIORITIES, query).map(({ word, kind }) => ({ kind, title: capital(word), insert: `!${word}` }));
  if (symbol === "^") {
    const again = /^every(?:[:\s]\s?(.*))?$/i.exec(typed);
    if (again) {
      const length = (again[1] ?? "").trim();
      const words = [...new Set([...AGAIN.filter((l) => l.startsWith(length)), ...(endings(length) ?? [])])];
      return matching(words.map((word) => ({ word })), length).map(({ word }) => ({ kind: "remind", title: remindLabel(readEarly(`every ${word}`), true), note: `^every:${word}`, insert: `^every:${word}` }));
    }
    const early = query.trim();
    const words = [...new Set([...REMINDERS.filter((r) => r.startsWith(early)), ...(endings(early) ?? []), ...["every:15m", "every:30m", "every:1h"].filter((r) => r.startsWith(early.toLowerCase()))])];
    return matching(words.map((word) => ({ word })), query).map(({ word }) => ({ kind: "remind", title: remindLabel(readEarly(word), !!quick.time), note: `^${word}`, insert: `^${word}` }));
  }
  if (symbol === "~") {
    const words = lists.map((word) => ({ word }));
    return matching(words, query.replace(/^"/, "")).slice(0, MOST).map(({ word }) => ({ kind: "list", title: word, insert: /^[\p{L}\p{N}_-]+$/u.test(word) ? `~${word}` : `~"${word}"` }));
  }
  if (symbol === "#") return matching(tags.map((word) => ({ word })), query).slice(0, MOST).map(({ word }) => ({ kind: "tag", title: word, insert: `#${word}` }));
  // A day or a time that is written already is not offered again.
  const has = (kind: string) => quick.marks.some((m) => m.kind === kind && m.from !== from);
  const today = !quick.due || quick.due === isoDay(now);
  const options = only === "time" && !query ? hoursOf(today, now).map((word) => ({ word, kind: only })) : moments(query.toLowerCase(), now);
  return matching(options, query)
    .filter((m) => !has(m.kind) && (!only || m.kind === only))
    .map(({ word, kind }) => {
      const { due, time } = parseQuick(`@${word}`, now);
      const note = due ? dayLabel(due, now) : undefined;
      if (kind === "time") return { kind, title: showTime(time!), note: has("day") ? undefined : note, insert: `@${word}` };
      return { kind, title: capital(word), note: note === capital(word) ? undefined : note, insert: `@${word}` };
    });
}
