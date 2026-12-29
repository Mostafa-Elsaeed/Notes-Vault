// Tasks that come back: "every day", "every 2 weeks on Monday, Thursday", "every month on the 31st", and " when done" when it is
// counted from the day it was done. Written after "🔁" as Obsidian's Tasks plugin does it.

import { addDays, addMonths, dateOf, isoDay, pad } from "@/lib/days";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// "Sun" and "sat" are words, too.
const DAY = "(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|mon|tues?|wed|thu(?:rs?)?|fri)";
const DAYS = String.raw`${DAY}(?:(?:, and |, ?| and | & )${DAY})*`;
const COUNT = String.raw`(?:(?:\d{1,2}|other|second|third) )?`;
/** As it is said. It has no groups that count. */
export const EVERY = String.raw`every (?:(?:weekday|workday|weekend)|${COUNT}(?:(?:day|week|month|year)s?(?: on (?:the )?(?:${DAYS}|\d{1,2}(?:st|nd|rd|th)))?|${DAYS}))\b(?:,? (?:when|after)(?: it is)? done\b)?`;
const WHOLE = new RegExp(`^${EVERY}$`, "i");

interface Rule {
  n: number;
  unit: "day" | "weekday" | "week" | "month" | "year";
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
  const main = said.replace(/,? (?:when|after)(?: it is)? done$/, "").slice("every ".length);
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

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const fromMonday = (day: number) => (day + 6) % 7;

function write({ n, unit, days, date, whenDone }: Rule) {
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
export const repeatLabel = (repeat: string) => repeat[0].toUpperCase() + repeat.slice(1);

const inMonth = (year: number, month: number, date: number) => new Date(year, month, Math.min(date, new Date(year, month + 1, 0).getDate()));

function step(d: Date, { n, unit, days, date }: Rule): Date {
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
