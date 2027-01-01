// What the text of a task says: "Call Omar #work !Priority:High, @Date:29/12/2026, @Time:5:00pm" (see fields.ts). A line with the
// signs of Obsidian's Tasks plugin is understood, too, and keeps them: "Call Omar #work ⏰ 17:00 ⏫ 📅 2026-12-29". The time is
// ours there; the plugin takes it for a part of the text.

import { EARLY_SHORT, readEarly } from "./early";
import { type FieldKind, takeFields, writeField, writeFields } from "./fields";
import { readRepeat, REPEAT_VALUE } from "./repeat";

export type Priority = "high" | "medium" | "low" | null;

export interface Task {
  /** The Markdown of the task, without the marks below. */
  body: string;
  due: string | null;
  /** The date is a part of the sentence, and not a mark. */
  inText: boolean;
  time: string | null;
  priority: Priority;
  /** How long before its time, or in the morning when it has none, or again and again from then on: see early.ts. Null for the usual: at its time, and not at all without one. */
  remind: string | null;
  /** When it comes back once it is done: see repeat.ts. */
  repeat: string | null;
  /** The day it was done. */
  finished: string | null;
  /** How long it was worked on: see spent.ts. */
  spent?: string;
  /** Marks that the app does not use, such as a start date or a rule for repeating that it does not know. They are kept. */
  other: string[];
  /** The name for links to this line: always the last thing in it. */
  block: string | null;
  /** It is written with the signs of Obsidian's plugin. */
  signs?: boolean;
}

const DAY = String.raw`(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)`;
const mark = (signs: string, value: string) => new RegExp(String.raw`(?:${signs})\uFE0F?\s*${value}`, "u");
const DUE = new RegExp(String.raw`[[(]?(?:📅|📆|🗓|\bdue::?)\uFE0F?\s*${DAY}[\])]?`, "iu");
const PLANNED = mark("⏳|⌛", DAY);
const FINISHED = mark("✅", DAY);
const TIME = mark("⏰", String.raw`(\d{1,2}:\d{2}(?::\d{2})?)(?!\d)`);
/** Ours, too: "🔔 10m" or "🔔 1h10m". */
const REMIND = mark("🔔", String.raw`(${EARLY_SHORT})(?!\w)`);
/** With other words after it, it can be a rule of the plugin that would be misread here. */
const REPEAT = new RegExp(String.raw`🔁\uFE0F?\s*(${REPEAT_VALUE})(?=\s*(?:$|[^\s\w,!]))`, "iu");
const PRIORITY = /(🔺|⏫|🔼|🔽|⏬)\uFE0F?/u;
const OTHER = new RegExp(String.raw`(?:(?:➕|🛫|⏳|⌛|❌)\uFE0F?\s*${DAY}|🔁\uFE0F?\s*[\w ,!]+|(?:🆔|⛔|🏁)\uFE0F?\s*[\w,-]+)`, "gu");
const BARE_DAY = new RegExp(DAY, "u");
const ADDRESS = /https?:\/\/\S+/g;
export const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

const LEVELS: Record<string, Priority> = { "🔺": "high", "⏫": "high", "🔼": "medium", "🔽": "low", "⏬": "low" };
const SIGNS = { high: "⏫", medium: "🔼", low: "🔽" };

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
/** With addresses blanked out, so that a date inside of one does not count. */
const dayInText = (body: string) => BARE_DAY.exec(body.replace(ADDRESS, (a) => " ".repeat(a.length)));

/** A list or a status in a line is a wish that is still to be done: see symbols.ts. */
const IN_LINES: FieldKind[] = ["priority", "day", "time", "remind", "repeat", "done", "spent"];

export function parseTask(text: string): Task {
  let rest = text;
  const take = (what: RegExp) => {
    const m = what.exec(rest);
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return m?.[1] ?? null;
  };
  const block = take(/\s(\^[\w-]+)\s*$/);
  const { values, rest: unnamed } = takeFields(rest, IN_LINES);
  rest = unnamed;
  const finished = take(FINISHED);
  const due = take(DUE);
  const time = take(TIME);
  const remind = take(REMIND);
  const repeat = take(REPEAT);
  const sign = take(PRIORITY);
  const other = (rest.match(OTHER) ?? []).map(tidy);
  const body = tidy(rest.replace(OTHER, " "));
  const planned = other.map((o) => PLANNED.exec(o)?.[1]).find(Boolean) ?? null;
  const signs = other.length > 0 || [finished, due, time, remind, repeat, sign].some((s) => s !== null);
  const inText = values.day || due || planned ? null : (dayInText(body)?.[1] ?? null);
  return {
    body,
    due: values.day ?? due ?? planned ?? inText,
    inText: !!inText,
    time: values.time ?? time?.replace(/^\d:/, "0$&") ?? null,
    priority: (values.priority as Priority | undefined) ?? (sign ? LEVELS[sign] : null),
    remind: values.remind ?? (remind && readEarly(remind)),
    repeat: values.repeat ?? (repeat && readRepeat(repeat)),
    finished: values.done ?? finished,
    other,
    block,
    ...(values.spent && { spent: values.spent }),
    ...(signs && { signs }),
  };
}

export function writeTask(t: Task): string {
  if (!t.signs) return [t.body, writeFields({ priority: t.priority, day: t.inText ? null : t.due, time: t.time, remind: t.remind, repeat: t.repeat, done: t.finished, spent: t.spent }), t.block].filter(Boolean).join(" ");
  // A planned day is among the others already.
  const planned = t.other.some((o) => PLANNED.exec(o)?.[1] === t.due);
  return [t.body, t.time && `⏰ ${t.time}`, t.remind !== null && `🔔 ${t.remind}`, t.priority && SIGNS[t.priority], ...t.other, t.repeat && `🔁 ${t.repeat}`, t.due && !t.inText && !planned && `📅 ${t.due}`, t.finished && `✅ ${t.finished}`, t.spent && writeField("spent", t.spent), t.block]
    .filter(Boolean)
    .join(" ");
}

const NO_DAY = { time: null, remind: null, repeat: null };

/** @param time Undefined when it stays the same. */
export const withWhen = (t: Task, due: string | null, time?: string | null): Task => {
  const next = withDue(t, due);
  return due === null || time === undefined ? next : { ...next, time };
};

/** Gives it another day, or none, and then it has no time and does not repeat either. A date in the sentence is changed there. */
export function withDue(t: Task, due: string | null): Task {
  if (due === t.due) return t;
  // The sentence can have been changed since.
  const at = t.inText ? dayInText(t.body)?.index : undefined;
  if (at !== undefined) {
    const body = tidy(t.body.slice(0, at) + (due ?? "") + t.body.slice(at + 10));
    return { ...t, body, due, inText: !!due, ...(!due && NO_DAY) };
  }
  return { ...t, due, inText: false, ...(!due && NO_DAY), other: due ? t.other : t.other.filter((o) => !PLANNED.test(o)) };
}

/** The text without the marks of Markdown. */
export const plain = (body: string) =>
  tidy(
    body
      .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|__|~~|==|`/g, ""),
  );

/** Without its tags. */
export const stripTags = (body: string) => body.replace(/(?:^|\s)#[^\s#]+/g, "").trim();
export const tagsOf = (body: string) => [...body.matchAll(TAG)].map((m) => m[1]);
export const withoutTags = (body: string) => tidy(body.replace(TAG, " "));
