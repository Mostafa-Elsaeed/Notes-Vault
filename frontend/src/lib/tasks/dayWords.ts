// Days and times as they are written in a sentence: "next friday", "in 3 days", "5 jan", "5pm".

import { addDays, addMonths, isoDay, pad } from "@/lib/days";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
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

interface Found<T> {
  m: RegExpExecArray;
  value: T;
}

/** All that can be a day, those that are the clearest first. */
export const daysIn = (text: string, now: Date): Found<Date>[] =>
  DATES.flatMap(([pattern, read]) => {
    const m = pattern.exec(text);
    const value = m && read(m, now);
    return m && value && !Number.isNaN(value.getTime()) ? [{ m, value }] : [];
  });

/** The first time in the text, as "17:00". */
export function clockIn(text: string): Found<string> | null {
  const m = CLOCK.exec(text);
  if (!m) return null;
  const [, hour, minutes, half, hour24, minutes24] = m;
  const hours = hour ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour24);
  return { m, value: `${pad(hours)}:${minutes ?? minutes24 ?? "00"}` };
}
