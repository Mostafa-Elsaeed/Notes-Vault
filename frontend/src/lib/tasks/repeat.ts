// Tasks that come back: "every day", "every 2 weeks on Monday, Thursday", "every month on the 31st", and " when done" when it is
// counted from the day it was done. Written after "🔁" as Obsidian's Tasks plugin does it. Or any length of time, which can be
// shorter than a day: "30m", "1y1mo1d1h1m1s". Tasks and habits use the same rules.

import { addDays, addMonths, dateOf, isoDay, pad } from "@/lib/days";
import { addLength, HOUR_OR_MINUTE, isInDays, lengthOf, lengthParts, LONG_UNIT, sayEvery, SECOND, writeLength } from "./length";

/** For what has a day and no time. */
export const MORNING = "09:00";
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// "Sun" and "sat" are words, too.
const DAY = "(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|mon|tues?|wed|thu(?:rs?)?|fri)";
const DAYS = String.raw`${DAY}(?:(?:, and |, ?| and | & )${DAY})*`;
const COUNT = String.raw`(?:(?:\d{1,2}|other|second|third) )?`;
const CLOCK_UNIT = `(?:${HOUR_OR_MINUTE}|${SECOND})`;
const PART = String.raw`\d{1,4} ?(?:${LONG_UNIT}|${CLOCK_UNIT})`;
/** What the days below do not say: a part of a day, or several units. "Every hour", but "enjoy every minute" is a sentence. */
const LENGTH_SAID = String.raw`(?:${PART}(?:(?:,? and)? ?${PART})+|\d{1,4} ?${CLOCK_UNIT}|hour)`;
const WHEN_DONE = String.raw`(?:,? (?:when|after)(?: it is)? done\b)?`;
/** As it is said. It has no groups that count. */
const WHAT = String.raw`(?:${LENGTH_SAID}|(?:weekday|workday|weekend)|${COUNT}(?:(?:day|week|month|year)s?(?: on (?:the )?(?:${DAYS}|\d{1,2}(?:st|nd|rd|th)))?|${DAYS}))\b${WHEN_DONE}`;
export const EVERY = `every ${WHAT}`;
/** Where it is clear that it is a rule, a length is enough: "@Repeat:1h30m". */
export const REPEAT_VALUE = String.raw`(?:${EVERY}|(?:every (?:minute|second)|${PART}(?:(?:,? and)? ?${PART})*)\b${WHEN_DONE})`;
/** After a "*", nothing else is needed: "*daily", "*2w" and "*monday and friday". */
export const REPEAT_SHORT = `(?:${WHAT}|${REPEAT_VALUE}|(?:daily|weekly|monthly|yearly|weekdays|weekends)\\b${WHEN_DONE})`;
const NAMES: Record<string, string> = { daily: "day", weekly: "week", monthly: "month", yearly: "year", weekdays: "weekday", weekends: "weekend" };
const WHOLE = new RegExp(`^${REPEAT_VALUE}$`, "i");
const LENGTH = new RegExp(String.raw`^(?:every )?(${PART}(?:(?:,? and)? ?${PART})*)$`, "i");

interface Rule {
  n: number;
  unit: "day" | "weekday" | "week" | "month" | "year" | "length";
  /** It is written as a length: see length.ts. */
  length?: string;
  /** Days of the week, from 0 for Sunday. */
  days: number[];
  /** The day of the month, also when a shorter month does not have it. */
  date: number | null;
  whenDone: boolean;
}

function ruleOf(text: string): Rule | null {
  const said = text.trim().replace(/\s+/g, " ").toLowerCase();
  if (!WHOLE.test(said)) return null;
  const whenDone = / done$/.test(said);
  const all = said.replace(/,? (?:when|after)(?: it is)? done$/, "").replace(/^every (hour|minute|second)$/, "1 $1");
  const main = all.replace(/^every /, "");
  // "Every 2 days" stays as it is, and "2d" as well.
  if (LENGTH.test(all) && !(all !== main && /^\d+ (?:day|week|month|year)s?$/.test(main))) return ruleOfLength(all, whenDone);
  if (/^w(?:eek|ork)day/.test(main)) return { n: 1, unit: "weekday", days: [], date: null, whenDone };
  if (main === "weekend") return { n: 1, unit: "week", days: [6, 0], date: null, whenDone };
  const [, count, unit, on] = /^(?:(\d+|other|second|third) )?(?:(day|week|month|year)s?\b(?: on (?:the )?)?)?(.*)$/.exec(main)!;
  const n = Number(count) || { other: 2, second: 2, third: 3 }[count] || 1;
  const days = [...on.matchAll(/[a-z]{3,}/g)].map(([d]) => WEEKDAYS.findIndex((w) => w.toLowerCase().startsWith(d.slice(0, 3)))).filter((d) => d >= 0);
  const date = Number.parseInt(on) || null;
  // "Every day on the 5th" says nothing that can be done.
  if (count === "0" || (days.length && unit && unit !== "week") || (date && (unit !== "month" || date > 31))) return null;
  return { n, unit: days.length ? "week" : (unit as Rule["unit"]), days: [...new Set(days)], date, whenDone };
}

function ruleOfLength(text: string, whenDone: boolean): Rule | null {
  const parts = lengthParts(text);
  if (!parts.length) return null;
  const [{ n, name }] = parts;
  const isPlain = parts.length === 1 && isInDays(text);
  return { n: isPlain ? n : 1, unit: isPlain ? (name as Rule["unit"]) : "length", length: writeLength(parts), days: [], date: null, whenDone };
}

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const fromMonday = (day: number) => (day + 6) % 7;

function write({ n, unit, length, days, date, whenDone }: Rule) {
  if (length && !date) return length + (whenDone ? " when done" : "");
  const every = n === 1 ? `every ${unit}` : `every ${n} ${unit}s`;
  const on = days.length
    ? ` on ${[...days].sort((a, b) => fromMonday(a) - fromMonday(b)).map((d) => WEEKDAYS[d]).join(", ")}`
    : date
      ? ` on the ${ordinal(date)}`
      : "";
  return every + on + (whenDone ? " when done" : "");
}

/** The same rule is always written the same; null when it is none. */
export function readRepeat(text: string): string | null {
  const rule = ruleOf(text);
  return rule && write(rule);
}
/** The same for what is after a "*". */
export function readShort(text: string): string | null {
  const said = text.trim().replace(/^[a-z]+/i, (word) => NAMES[word.toLowerCase()] ?? word);
  return readRepeat(`every ${said}`) ?? readRepeat(said);
}
/** "Every day" is "*daily", and "every week on Monday, Friday" is "*monday, friday". */
export function writeShort(rule: string): string {
  const said = rule.replace(/^every (?:week on (?=\p{Lu}))?/iu, "").replace(/\p{Lu}/gu, (letter) => letter.toLowerCase());
  return `*${Object.keys(NAMES).find((name) => NAMES[name] === said && name.endsWith("ly")) ?? said}`;
}
/** The days of a rule for some days of every week, from 0 for Sunday. */
export function weekdaysOf(repeat: string): number[] {
  const { unit, n, days } = ruleOf(repeat)!;
  return unit === "weekday" ? [1, 2, 3, 4, 5] : unit === "week" && n === 1 ? days : [];
}
export function repeatLabel(repeat: string) {
  const rule = ruleOf(repeat);
  if (!rule?.length) return repeat[0].toUpperCase() + repeat.slice(1);
  return `Every ${sayEvery(rule.length)}${rule.whenDone ? " when done" : ""}`;
}

const inMonth = (year: number, month: number, date: number) => new Date(year, month, Math.min(date, new Date(year, month + 1, 0).getDate()));

function step(d: Date, { n, unit, length, days, date }: Rule): Date {
  if (unit === "length") return addLength(d, length!);
  if (unit === "day") return addDays(d, n);
  if (unit === "weekday") return addDays(d, d.getDay() === 5 ? 3 : d.getDay() === 6 ? 2 : 1);
  if (unit === "week" && days.length) {
    const monday = addDays(d, -fromMonday(d.getDay()));
    const inWeek = days.map(fromMonday).sort((a, b) => a - b);
    const later = inWeek.find((i) => i > fromMonday(d.getDay()));
    return later === undefined ? addDays(monday, 7 * n + inWeek[0]) : addDays(monday, later);
  }
  if (unit === "week") return addDays(d, 7 * n);
  if (unit === "year") return addMonths(d, 12 * n);
  if (!date) return addMonths(d, n);
  const here = inMonth(d.getFullYear(), d.getMonth(), date);
  return here > d ? here : inMonth(d.getFullYear(), d.getMonth() + n, date);
}

const isRuleByClock = ({ unit, length }: Rule) => unit === "length" && !isInDays(length!);
/** It can come back on the same day, so that its time changes, too. */
export const isByClock = (repeat: string) => isRuleByClock(ruleOf(repeat)!);

export interface Moment {
  due: string | null;
  time: string | null;
}
const clockOf = (d: Date) => [d.getHours(), d.getMinutes(), ...(d.getSeconds() ? [d.getSeconds()] : [])].map(pad).join(":");
const momentOf = (d: Date) => ({ due: isoDay(d), time: clockOf(d) });
export const dateOfMoment = (due: string, time: string) => new Date(`${due}T${time}`);

/** When it is there again. What was missed in between does not come back.
 *  @param doneOn The day it was done, which can be another one than that of now. */
export function nextMoment(repeat: string, { due, time }: Moment, now: Date, doneOn = isoDay(now)): { due: string; time: string | null } {
  const rule = ruleOf(repeat)!;
  if (!isRuleByClock(rule)) return { due: nextDay(repeat, due, doneOn), time };
  const { months, seconds } = lengthOf(rule.length!);
  let at = new Date(now);
  // "In 30 minutes" is on a full minute.
  at.setSeconds(seconds % 60 ? at.getSeconds() : 0, 0);
  if (due && time && !rule.whenDone) {
    at = dateOfMoment(due, time);
    // Every second since last year would be many steps. An hour is left for clocks that were changed.
    const missed = months ? 0 : Math.floor((now.getTime() - at.getTime()) / 1000 - 3600);
    if (missed > seconds) at.setSeconds(at.getSeconds() + Math.floor(missed / seconds) * seconds);
  }
  do at = step(at, rule);
  while (at <= now);
  return momentOf(at);
}

/** When a new one is there first. Without a time, "every 30 minutes" begins in 30 minutes. */
export function firstMoment(repeat: string, time: string | null, now: Date): { due: string; time: string | null } {
  if (!isByClock(repeat)) return { due: firstDay(repeat, time, now), time };
  const today = { due: isoDay(now), time };
  return time && dateOfMoment(today.due, time) > now ? today : nextMoment(repeat, today, now);
}

/** The day after this one that it is there again. One that was forgotten for a week does not come back for each day of it. */
export function nextDay(repeat: string, due: string | null, doneOn: string): string {
  const rule = ruleOf(repeat)!;
  let day = dateOf(rule.whenDone ? doneOn : (due ?? doneOn));
  do day = step(day, rule);
  while (isoDay(day) <= doneOn);
  return isoDay(day);
}

/** Whether it is for this day. For "every 3 days", every day can be one. */
export const isDayOf = (repeat: string, day: Date) => isRuleDay(ruleOf(repeat)!, day);
const isRuleDay = ({ unit, days, date }: Rule, day: Date) =>
  unit === "weekday" ? day.getDay() % 6 > 0 : days.length ? days.includes(day.getDay()) : !date || isoDay(day) === isoDay(inMonth(day.getFullYear(), day.getMonth(), date));

/** Until when it can be done again without having missed it. What is only "every week" can be done on any day of the next one. */
export function lastDay(repeat: string, doneOn: string): string {
  const rule = ruleOf(repeat)!;
  // In the last minute of that day, for what comes back after a part of a day.
  if (isRuleByClock(rule)) return isoDay(step(dateOfMoment(doneOn, "23:59"), rule));
  const next = step(dateOf(doneOn), rule);
  if (rule.days.length || rule.date) return isoDay(next);
  if (rule.unit === "week") return isoDay(addDays(next, 6 - fromMonday(next.getDay())));
  if (rule.unit === "month") return isoDay(new Date(next.getFullYear(), next.getMonth() + 1, 0));
  return isoDay(next);
}

/** The first day of a new one: today, when it is such a day and its time is still to come. */
export function firstDay(repeat: string, time: string | null, now: Date): string {
  const rule = ruleOf(repeat)!;
  const today = addDays(now, 0);
  if (isRuleDay(rule, today) && !(time && time <= `${pad(now.getHours())}:${pad(now.getMinutes())}`)) return isoDay(today);
  // Every second week on Monday starts with the next Monday.
  return isoDay(step(today, { ...rule, n: rule.days.length || rule.date ? 1 : rule.n }));
}

/** From 31 January it goes to 28 February and back to 31 March, so the day has to be in the rule. */
export function keepDate(repeat: string, due: string | null): string {
  const rule = ruleOf(repeat)!;
  const date = due ? dateOf(due).getDate() : 0;
  return rule.unit === "month" && !rule.date && date > 28 ? write({ ...rule, date }) : repeat;
}
