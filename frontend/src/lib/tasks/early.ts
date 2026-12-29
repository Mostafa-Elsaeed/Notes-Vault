// How long before a task its reminder comes, written as "10m", "1h10m" or "1y3mo2d". It is kept in that form, and not
// as minutes, because a month before 1 March is 1 February, however long that is.

import { addDays, addMonths } from "@/lib/days";

/** From the longest to the shortest. */
const UNITS = [
  { sign: "y", name: "year", months: 12, minutes: 0 },
  { sign: "mo", name: "month", months: 1, minutes: 0 },
  { sign: "w", name: "week", months: 0, minutes: 7 * 1440 },
  { sign: "d", name: "day", months: 0, minutes: 1440 },
  { sign: "h", name: "hour", months: 0, minutes: 60 },
  { sign: "m", name: "minute", months: 0, minutes: 1 },
];
const SIGNS = UNITS.map((u) => u.sign);
export const AT_ITS_TIME = "0m";

const UNIT = "(?:y(?:(?:ea)?rs?)?|mo(?:nths?|s)?|w(?:(?:ee)?ks?)?|d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?)";
/** After a "^". A number alone is minutes, also after hours: "1h30". */
export const EARLY = String.raw`\d{1,3}(?: ?${UNIT}(?:[ ^]?\d{1,3}${UNIT})*(?:(?<=h)\d{1,2})?)?`;
export const EARLY_WORDS = String.raw`\d{1,3} ?${UNIT}(?:(?:,? and|,)? ?\d{1,3} ?${UNIT})*`;
/** As it is in the line of a task. */
export const EARLY_SHORT = String.raw`(?:\d{1,3}(?:mo|[ywdhm]))+`;

function lengthOf(text: string) {
  let months = 0;
  let minutes = 0;
  for (const [, n, word] of text.toLowerCase().matchAll(/(\d+)\s*(mo|[ywdhm])?/g)) {
    const unit = UNITS.find((u) => u.sign === (word ?? "m"))!;
    months += Number(n) * unit.months;
    minutes += Number(n) * unit.minutes;
  }
  return { months, minutes };
}

function partsOf(text: string) {
  const { months, minutes } = lengthOf(text);
  const days = Math.floor(minutes / 1440);
  // "10 days" says more than "1 week 3 days".
  const weeks = days % 7 ? 0 : days / 7;
  const counts = [Math.floor(months / 12), months % 12, weeks, weeks ? 0 : days, Math.floor((minutes % 1440) / 60), minutes % 60];
  const parts = UNITS.map(({ sign, name }, i) => ({ sign, name, n: counts[i] })).filter((p) => p.n);
  return parts.length ? parts : [{ sign: "m", name: "minute", n: 0 }];
}

/** The same length is always written the same: "90 min" is "1h30m". */
export const readEarly = (text: string) => partsOf(text).map((p) => p.n + p.sign).join("");
/** What someone wrote, with or without the "^" and "before"; null when it is no length. */
export function understandEarly(text: string): string | null {
  const m = new RegExp(String.raw`^\^?\s*(${EARLY}|${EARLY_WORDS})(?: before)?$`, "i").exec(text.trim());
  return m && readEarly(m[1]);
}
/** "1 hour 10 minutes before" */
export const beforeLabel = (early: string) => `${partsOf(early).map((p) => `${p.n} ${p.name}${p.n === 1 ? "" : "s"}`).join(" ")} before`;
/** Only days and longer: those are for tasks without a time, too. */
export const isWholeDays = (early: string) => lengthOf(early).minutes % 1440 === 0;

/** Counted by the calendar and the clock: a day before is the same time, also when the clocks change in between. */
export function before(at: Date, early: string): Date {
  const { months, minutes } = lengthOf(early);
  const day = addDays(addMonths(at, -months), -Math.floor(minutes / 1440));
  day.setHours(at.getHours(), at.getMinutes() - (minutes % 1440));
  return day;
}

/** What a number that is being typed can become: "1y3" can go on with months, weeks, … and "15" with any unit. Null when no number is open. */
export function endings(typed: string): string[] | null {
  const m = new RegExp(String.raw`^((?:\d{1,3}(?:mo|[ywdhm])\^?)*)\d{1,3}$`, "i").exec(typed);
  if (!m) return null;
  const last = /(mo|[ywdhm])\^?$/i.exec(m[1])?.[1].toLowerCase();
  const left = SIGNS.slice(last ? SIGNS.indexOf(last) + 1 : 0);
  // Alone, minutes are the most likely.
  return (last ? left : left.reverse()).map((sign) => typed + sign);
}
