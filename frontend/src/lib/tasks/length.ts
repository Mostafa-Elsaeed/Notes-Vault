// A length of time, written as "10m", "1h10m" or "1y1mo1d1h1m1s". It is kept in that form, and not as seconds, because a month
// after 1 February is 1 March, however long that is. Reminders and repeats use the same one.

import { addDays, addMonths } from "@/lib/days";

const DAY = 86_400;
/** From the longest to the shortest. "m" is a minute, and "mo" a month. */
const UNITS = [
  { sign: "y", name: "year", months: 12, seconds: 0 },
  { sign: "mo", name: "month", months: 1, seconds: 0 },
  { sign: "w", name: "week", months: 0, seconds: 7 * DAY },
  { sign: "d", name: "day", months: 0, seconds: DAY },
  { sign: "h", name: "hour", months: 0, seconds: 3600 },
  { sign: "m", name: "minute", months: 0, seconds: 60 },
  { sign: "s", name: "second", months: 0, seconds: 1 },
];
export const SIGNS = UNITS.map((u) => u.sign);

export const LONG_UNIT = "y(?:(?:ea)?rs?)?|mo(?:nths?|s)?|w(?:(?:ee)?ks?)?|d(?:ays?)?";
export const HOUR_OR_MINUTE = "h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?";
export const SECOND = "s(?:ec(?:ond)?s?)?";

/** A number without a unit is minutes. */
export function lengthOf(text: string) {
  let months = 0;
  let seconds = 0;
  for (const [, n, word] of text.toLowerCase().matchAll(/(\d+)\s*(mo|[ywdhms])?/g)) {
    const unit = UNITS.find((u) => u.sign === (word ?? "m"))!;
    months += Number(n) * unit.months;
    seconds += Number(n) * unit.seconds;
  }
  return { months, seconds };
}

export interface LengthPart {
  sign: string;
  name: string;
  n: number;
}
/** What it is made of, with as few units as it needs. None for no time at all. */
export function lengthParts(text: string): LengthPart[] {
  const { months, seconds } = lengthOf(text);
  const days = Math.floor(seconds / DAY);
  // "10 days" says more than "1 week 3 days".
  const weeks = days % 7 ? 0 : days / 7;
  const counts = [Math.floor(months / 12), months % 12, weeks, weeks ? 0 : days, Math.floor((seconds % DAY) / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return UNITS.map(({ sign, name }, i) => ({ sign, name, n: counts[i] })).filter((p) => p.n);
}

export const writeLength = (parts: LengthPart[]) => parts.map((p) => p.n + p.sign).join("");
/** "1 hour 10 minutes" */
export const sayLength = (parts: LengthPart[]) => parts.map((p) => `${p.n} ${p.name}${p.n === 1 ? "" : "s"}`).join(" ");
/** Only days and longer. */
/** What comes after "every": "15 minutes", but "hour" and not "1 hour". */
export const sayEvery = (text: string) => sayLength(lengthParts(text)).replace(/^1 (?=[a-z]+$)/, "");
export const isInDays = (text: string) => lengthOf(text).seconds % DAY === 0;

/** Counted by the calendar and the clock: a day later is the same time, also when the clocks change in between. @param n Less than 0 to go back. */
export function addLength(at: Date, text: string, n = 1): Date {
  const { months, seconds } = lengthOf(text);
  const next = addDays(addMonths(at, n * months), n * Math.floor(seconds / DAY));
  next.setHours(at.getHours(), at.getMinutes(), at.getSeconds() + n * (seconds % DAY));
  return next;
}

/** What a number that is being typed can become: "1y3" can go on with months, weeks, … and "15" with any unit. Null when no number is open. */
export function endings(typed: string, signs = SIGNS): string[] | null {
  const unit = `(?:mo|[${signs.filter((s) => s !== "mo").join("")}])`;
  const m = new RegExp(String.raw`^((?:\d{1,3}${unit}\^?)*)\d{1,3}$`, "i").exec(typed);
  if (!m) return null;
  const last = new RegExp(String.raw`(${unit})\^?$`, "i").exec(m[1])?.[1].toLowerCase();
  const left = signs.slice(last ? signs.indexOf(last) + 1 : 0);
  if (last) return left.map((sign) => typed + sign);
  // Alone, minutes are the most likely, and seconds the least.
  return [...left.filter((s) => s !== "s").reverse(), ...left.filter((s) => s === "s")].map((sign) => typed + sign);
}
