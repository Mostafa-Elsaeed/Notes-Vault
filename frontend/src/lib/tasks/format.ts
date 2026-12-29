// What the text of a task says: its date, time and priority. Written as Obsidian's Tasks plugin does it, so that the same notes
// work there: "Call Omar #work ⏰ 17:00 ⏫ 📅 2026-12-29". The time is ours; the plugin takes it for a part of the text.

export type Priority = "high" | "medium" | "low" | null;

export interface Task {
  /** The Markdown of the task, without the marks below. */
  body: string;
  due: string | null;
  /** The date is a part of the sentence, and not a mark. */
  inText: boolean;
  time: string | null;
  priority: Priority;
  /** How many minutes before its time, or in the morning when it has none. Null for the usual: at its time, and not at all without one. */
  remind: number | null;
  /** The day it was done. */
  finished: string | null;
  /** Marks that the app does not use, such as a start date or a repetition. They are kept. */
  other: string[];
  /** The name for links to this line: always the last thing in it. */
  block: string | null;
}

const DAY = String.raw`(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)`;
const mark = (signs: string, value: string) => new RegExp(String.raw`(?:${signs})\uFE0F?\s*${value}`, "u");
const DUE = new RegExp(String.raw`[[(]?(?:📅|📆|🗓|\bdue::?)\uFE0F?\s*${DAY}[\])]?`, "iu");
const PLANNED = mark("⏳|⌛", DAY);
const FINISHED = mark("✅", DAY);
const TIME = mark("⏰", String.raw`(\d{1,2}:\d{2})(?!\d)`);
/** Ours, too: "🔔 10m". */
const REMIND = mark("🔔", String.raw`(\d{1,3}[mhd])(?!\w)`);
const PRIORITY = /(🔺|⏫|🔼|🔽|⏬)\uFE0F?/u;
const OTHER = new RegExp(String.raw`(?:(?:➕|🛫|⏳|⌛|❌)\uFE0F?\s*${DAY}|🔁\uFE0F?\s*[\w ,!]+|(?:🆔|⛔|🏁)\uFE0F?\s*[\w,-]+)`, "gu");
const BARE_DAY = new RegExp(DAY, "u");
const ADDRESS = /https?:\/\/\S+/g;
export const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

const LEVELS: Record<string, Priority> = { "🔺": "high", "⏫": "high", "🔼": "medium", "🔽": "low", "⏬": "low" };
const SIGNS = { high: "⏫", medium: "🔼", low: "🔽" };

const MINUTES = { m: 1, h: 60, d: 1440 };
type Unit = keyof typeof MINUTES;
/** "10m" in minutes. */
export const minutesOf = (text: string) => Number.parseInt(text, 10) * MINUTES[text.at(-1) as Unit];
const inUnits = (minutes: number): [number, Unit] => {
  const unit = minutes && minutes % MINUTES.d === 0 ? "d" : minutes && minutes % MINUTES.h === 0 ? "h" : "m";
  return [minutes / MINUTES[unit], unit];
};
export const shortTime = (minutes: number) => inUnits(minutes).join("");
/** "10 minutes before" */
export function beforeLabel(minutes: number) {
  const [n, unit] = inUnits(minutes);
  return `${n} ${{ m: "minute", h: "hour", d: "day" }[unit]}${n === 1 ? "" : "s"} before`;
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
/** With addresses blanked out, so that a date inside of one does not count. */
const dayInText = (body: string) => BARE_DAY.exec(body.replace(ADDRESS, (a) => " ".repeat(a.length)));

export function parseTask(text: string): Task {
  let rest = text;
  const take = (what: RegExp) => {
    const m = what.exec(rest);
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return m?.[1] ?? null;
  };
  const block = take(/\s(\^[\w-]+)\s*$/);
  const finished = take(FINISHED);
  const due = take(DUE);
  const time = take(TIME);
  const remind = take(REMIND);
  const sign = take(PRIORITY);
  const other = (rest.match(OTHER) ?? []).map(tidy);
  const body = tidy(rest.replace(OTHER, " "));
  const planned = other.map((o) => PLANNED.exec(o)?.[1]).find(Boolean) ?? null;
  const inText = due || planned ? null : (dayInText(body)?.[1] ?? null);
  return { body, due: due ?? planned ?? inText, inText: !!inText, time: time?.padStart(5, "0") ?? null, priority: sign ? LEVELS[sign] : null, remind: remind ? minutesOf(remind) : null, finished, other, block };
}

export function writeTask(t: Task): string {
  // A planned day is among the others already.
  const planned = t.other.some((o) => PLANNED.exec(o)?.[1] === t.due);
  return [t.body, t.time && `⏰ ${t.time}`, t.remind !== null && `🔔 ${shortTime(t.remind)}`, t.priority && SIGNS[t.priority], ...t.other, t.due && !t.inText && !planned && `📅 ${t.due}`, t.finished && `✅ ${t.finished}`, t.block]
    .filter(Boolean)
    .join(" ");
}

/** Gives it another day, or none. A date in the sentence is changed there. */
export function withDue(t: Task, due: string | null): Task {
  if (due === t.due) return t;
  // The sentence can have been changed since.
  const at = t.inText ? dayInText(t.body)?.index : undefined;
  if (at !== undefined) {
    const body = tidy(t.body.slice(0, at) + (due ?? "") + t.body.slice(at + 10));
    return { ...t, body, due, inText: !!due, time: due ? t.time : null, remind: due ? t.remind : null };
  }
  return { ...t, due, inText: false, time: due ? t.time : null, remind: due ? t.remind : null, other: due ? t.other : t.other.filter((o) => !PLANNED.test(o)) };
}

/** The text without the marks of Markdown. */
export const plain = (body: string) =>
  tidy(
    body
      .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|__|~~|==|`/g, ""),
  );

export const tagsOf = (body: string) => [...body.matchAll(TAG)].map((m) => m[1]);
export const withoutTags = (body: string) => tidy(body.replace(TAG, " "));
