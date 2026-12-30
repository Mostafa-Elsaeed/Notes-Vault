// What a task says about itself, written with a symbol and a name: "!Priority:High, %Status:Todo, @Date:30/12/2027, @Time:12:00pm,
// ^Reminder:1h30m, ~List:Home". It is the same in every note, and each has its own colour there.

import { dateOf, isoDay, pad } from "@/lib/days";
import { againOf, AT_ITS_TIME, beforeLabel, EARLY, readEarly } from "./early";
import { isOwnStatus, statusIn } from "./lines";
import { sayEvery } from "./length";
import { readRepeat, REPEAT_VALUE, repeatLabel } from "./repeat";
import { readSpent, SPENT } from "./spent";

export type FieldKind = "priority" | "status" | "day" | "time" | "remind" | "repeat" | "done" | "spent" | "list";

interface Spec {
  kind: FieldKind;
  sign: string;
  /** The first one is written, all are understood. */
  names: string[];
  value: string;
  /** The value as the app keeps it, or null when it is none. */
  read: (text: string) => string | null;
  write: (value: string) => string;
  /** Two can be of the same kind, each for some of its values. */
  fits?: (value: string) => boolean;
  /** Between the name and the value. */
  between?: string;
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);
const DAY = String.raw`\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}`;

function readDay(text: string): string | null {
  const parts = text.split(/[/.-]/).map(Number);
  const [year, month, day] = parts[0] > 31 ? parts : [...parts].reverse();
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? isoDay(date) : null;
}
function writeDay(day: string) {
  const d = dateOf(day);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function readTime(text: string): string | null {
  const [, hour, minutes = "00", seconds, half] = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))? ?([ap]m)?$/i.exec(text)!;
  const n = Number(hour);
  if (Number(minutes) > 59 || Number(seconds ?? 0) > 59 || (half ? n < 1 || n > 12 : n > 23)) return null;
  return `${pad(half ? (n % 12) + (half.toLowerCase() === "pm" ? 12 : 0) : n)}:${minutes}${Number(seconds ?? 0) ? `:${seconds}` : ""}`;
}
function writeTime(time: string) {
  const [hour, ...others] = time.split(":");
  return `${Number(hour) % 12 || 12}:${others.join(":")}${Number(hour) < 12 ? "am" : "pm"}`;
}
const readAgain = (text: string) => {
  const again = readEarly(`every ${text}`);
  return again === AT_ITS_TIME ? null : again;
};
const NAME = String.raw`"[^"\n]+"|[\p{L}\p{N}_-]+`;
const writeName = (name: string) => (/^[\p{L}\p{N}_-]+$/u.test(name) ? name : `"${name}"`);
const oneOf = (words: Record<string, string>) => (text: string) => words[text.toLowerCase().replace(/\s/g, "")] ?? null;

/** In the order in which they are written. */
const SPECS: Spec[] = [
  { kind: "priority", sign: "!", names: ["Priority"], value: String.raw`\p{L}+`, read: oneOf({ high: "high", medium: "medium", low: "low" }), write: capital },
  { kind: "status", sign: "%", names: ["Status"], value: `to do|${NAME}`, read: statusIn, write: (v) => (isOwnStatus(v) ? writeName(v) : capital(v)) },
  { kind: "day", sign: "@", names: ["Date", "Day"], value: DAY, read: readDay, write: writeDay },
  { kind: "time", sign: "@", names: ["Time"], value: String.raw`\d{1,2}(?::\d{2}){0,2}(?: ?[ap]m)?`, read: readTime, write: writeTime },
  { kind: "remind", sign: "^", names: ["Reminder", "Remind"], value: EARLY, read: readEarly, write: (v) => v, fits: (v) => !againOf(v) },
  { kind: "remind", sign: "^", names: ["Every"], value: EARLY, read: readAgain, write: (v) => againOf(v) ?? v, fits: (v) => !!againOf(v), between: String.raw`(?::\s?|\s)` },
  { kind: "repeat", sign: "@", names: ["Repeat"], value: REPEAT_VALUE, read: readRepeat, write: (v) => v },
  { kind: "done", sign: "@", names: ["Done"], value: DAY, read: readDay, write: writeDay },
  { kind: "spent", sign: "@", names: ["Spent"], value: SPENT, read: readSpent, write: (v) => v },
  { kind: "list", sign: "~", names: ["List"], value: NAME, read: (v) => v.replace(/^"|"$/g, ""), write: writeName },
];
const PATTERNS = SPECS.map((spec) => ({ ...spec, pattern: new RegExp(String.raw`(?<![^\s,(])${spec.sign === "^" ? "\\^" : spec.sign}(?:${spec.names.join("|")})${spec.between ?? String.raw`:\s?`}(${spec.value})(?![\p{L}\p{N}:/])`, "giu") }));
const specOf = (kind: FieldKind, value: string) => SPECS.find((s) => s.kind === kind && (s.fits?.(value) ?? true))!;

export interface Field {
  kind: FieldKind;
  /** Its name, as it is shown. */
  name: string;
  from: number;
  to: number;
  /** Where its value starts, which ends with it. */
  valueFrom: number;
  value: string;
}

/** All fields in a text, in its order. One with a value that is none, such as "!Priority:Blue", is only text. */
export function fieldsIn(text: string): Field[] {
  if (!/[!%@^~]\p{L}+[:\s]/u.test(text)) return [];
  return PATTERNS.flatMap(({ kind, names, pattern, read }) =>
    [...text.matchAll(pattern)].flatMap((m) => {
      const value = read(m[1].trim());
      const to = m.index + m[0].length;
      return value === null ? [] : [{ kind, name: names[0], from: m.index, to, valueFrom: to - m[1].length, value }];
    }),
  ).sort((a, b) => a.from - b.from);
}

/** Its end with the comma after it. */
export const endWithComma = (text: string, { to }: Field) => to + (/^\s*,/.exec(text.slice(to))?.[0].length ?? 0);

/** The values of these kinds, and the text without them. When something is said twice, the first one counts. */
export function takeFields(text: string, kinds: FieldKind[]): { values: Partial<Record<FieldKind, string>>; rest: string } {
  const values: Partial<Record<FieldKind, string>> = {};
  let rest = text;
  for (const field of fieldsIn(text).filter((f) => kinds.includes(f.kind)).reverse()) {
    values[field.kind] = field.value;
    rest = `${rest.slice(0, field.from)} ${rest.slice(endWithComma(text, field))}`;
  }
  return { values, rest };
}

export const writeField = (kind: FieldKind, value: string) => {
  const { sign, names, write } = specOf(kind, value);
  return `${sign}${names[0]}:${write(value)}`;
};
export const writeFields = (values: Partial<Record<FieldKind, string | null | undefined>>) => [...new Set(SPECS.map((s) => s.kind))].flatMap((kind) => (values[kind] ? [writeField(kind, values[kind]!)] : [])).join(", ");

/** For its colour: "is-priority is-high". */
export const fieldClass = ({ kind, value }: Pick<Field, "kind" | "value">, base = "task-field") => `${base} is-${kind}${kind === "priority" || (kind === "status" && !isOwnStatus(value)) ? ` is-${value}` : ""}`;

/** The value as it is shown: in words, and a list without its quotes. */
export function shownValue({ kind, value }: Pick<Field, "kind" | "value">): string {
  if (kind === "list" || (kind === "status" && isOwnStatus(value))) return value;
  if (kind === "status" && value === "todo") return "To do";
  if (kind === "repeat") return repeatLabel(value);
  if (kind === "remind") return againOf(value) ? sayEvery(againOf(value)!) : value === AT_ITS_TIME ? "At its time" : beforeLabel(value);
  return capital(specOf(kind, value).write(value));
}
/** What the app writes itself. */
const OURS: FieldKind[] = ["done", "spent"];
/** What can still be said about a task, and how that begins. */
export const missingFields = (text: string) => {
  const there = fieldsIn(text).map((f) => f.kind);
  return SPECS.filter(({ kind }) => !OURS.includes(kind) && !there.includes(kind)).map(({ kind, sign, names }) => ({ kind, name: names[0], start: `${sign}${names[0]}:` }));
};
