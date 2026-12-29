// What can follow a symbol in the field for a new task: "@" a day or time, "^" a reminder, "!" a priority, "~" a list, "#" a tag.

import { dayLabel } from "@/lib/days";
import { beforeLabel, minutesOf } from "./format";
import { parseQuick, type Quick } from "./quick";

export const SYMBOLS = ["@", "^", "!", "~", "#"] as const;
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
  const m = /(?:^|\s)([@^!~#])((?:(?!\s[@^!~#]).)*)$/u.exec(text.slice(0, cursor));
  if (!m || /^\s/.test(m[2])) return null;
  return { symbol: m[1] as Symbol, from: cursor - m[2].length - 1, query: m[2] };
}

export interface Suggestion {
  kind: "day" | "time" | "remind" | "priority" | "list" | "tag";
  title: string;
  note?: string;
  /** Takes the place of the symbol and what is after it. */
  insert: string;
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const TIMES = ["9:00", "12:00", "15:00", "18:00", "21:00"];
export const REMINDERS = ["0m", "5m", "10m", "30m", "1h", "2h", "1d", "2d"];
const PRIORITIES = [
  { word: "high", kind: "priority" as const },
  { word: "medium", kind: "priority" as const },
  { word: "low", kind: "priority" as const },
];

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

/** Without a time, a reminder comes in the morning. */
export const remindLabel = (minutes: number, hasTime: boolean) => (minutes ? beforeLabel(minutes) : hasTime ? "At its time" : "On the day");

const MOST = 12;

export function suggest({ symbol, query }: Typed, { quick, lists, tags, now = new Date() }: { quick: Quick; lists: string[]; tags: string[]; now?: Date }): Suggestion[] {
  if (symbol === "!") return matching(PRIORITIES, query).map(({ word, kind }) => ({ kind, title: capital(word), insert: `!${word}` }));
  if (symbol === "^") {
    // Any number, in each unit.
    const typed = /^(\d{1,3})$/.exec(query.trim())?.[1];
    const words = typed ? [...new Set([...REMINDERS.filter((r) => r.startsWith(typed)), `${typed}m`, `${typed}h`, `${typed}d`])] : REMINDERS;
    return matching(words.map((word) => ({ word })), query).map(({ word }) => ({ kind: "remind", title: remindLabel(minutesOf(word), !!quick.time), note: `^${word}`, insert: `^${word}` }));
  }
  if (symbol === "~") {
    const words = lists.map((word) => ({ word }));
    return matching(words, query.replace(/^"/, "")).slice(0, MOST).map(({ word }) => ({ kind: "list", title: word, insert: /^[\p{L}\p{N}_-]+$/u.test(word) ? `~${word}` : `~"${word}"` }));
  }
  if (symbol === "#") return matching(tags.map((word) => ({ word })), query).slice(0, MOST).map(({ word }) => ({ kind: "tag", title: word, insert: `#${word}` }));
  // A day or a time that is written already is not offered again.
  const has = (kind: string) => quick.marks.some((m) => m.kind === kind);
  return matching(moments(query.toLowerCase(), now), query)
    .filter((m) => !has(m.kind))
    .map(({ word, kind }) => {
      const { due, time } = parseQuick(`@${word}`, now);
      const note = due ? dayLabel(due, now) : undefined;
      if (kind === "time") return { kind, title: time!, note: has("day") ? undefined : note, insert: `@${word}` };
      return { kind, title: capital(word), note: note === capital(word) ? undefined : note, insert: `@${word}` };
    });
}
