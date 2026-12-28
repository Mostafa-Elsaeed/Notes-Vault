// Understands a task as it is typed: "Call Omar tomorrow 5pm !high #work ~Clients".

import { addDays, addMonths, isoDay, pad } from "@/lib/days";
import type { Priority } from "./format";

export interface Quick {
  title: string;
  due: string | null;
  time: string | null;
  priority: Priority;
  /** The list after "~". */
  list: string | null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const PRIORITIES: Record<string, Priority> = { high: "high", "1": "high", "!!": "high", medium: "medium", "2": "medium", "!": "medium", low: "low", "3": "low" };

/** A day and month without a year is the next one that comes. */
function dayOfMonth(day: string, month: string, year: string | undefined, now: Date): Date | null {
  const at = MONTHS.indexOf(month.slice(0, 3).toLowerCase());
  const date = new Date(Number(year ?? now.getFullYear()), at, Number(day));
  if (date.getMonth() !== at) return null;
  return !year && isoDay(date) < isoDay(now) ? new Date(date.getFullYear() + 1, at, Number(day)) : date;
}

/** Short names of days are words, too ("sun cream"), so they need "on" or "next" before them. */
const DATES: [RegExp, (m: RegExpExecArray, now: Date) => Date | null][] = [
  [/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))],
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
    /\b(?:(on|this|next) (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)|(?:(on|this|next) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b(?!['’])/i,
    (m, now) => {
      const wanted = WEEKDAYS.findIndex((d) => d.startsWith((m[2] ?? m[4]).toLowerCase().slice(0, 3)));
      // "Next Friday" is the one in the week that begins next Monday.
      if ((m[1] ?? m[3])?.toLowerCase() === "next") return addDays(now, 7 - ((now.getDay() + 6) % 7) + ((wanted + 6) % 7));
      return addDays(now, (wanted - now.getDay() + 7) % 7 || 7);
    },
  ],
  [new RegExp(String.raw`\b(?:on )?(\d{1,2})(?:st|nd|rd|th)? ${MONTH}\b(?: (\d{4})\b)?`, "i"), (m, now) => dayOfMonth(m[1], m[2], m[3], now)],
  [new RegExp(String.raw`\b(?:on )?${MONTH} (\d{1,2})(?:st|nd|rd|th)?\b(?!:)(?:,? (\d{4})\b)?`, "i"), (m, now) => dayOfMonth(m[2], m[1], m[3], now)],
];

/** @param skipDate The user said that it is not a date. */
export function parseQuick(input: string, now = new Date(), skipDate = false): Quick {
  // Addresses are left alone.
  const addresses: string[] = [];
  let text = input.replace(/https?:\/\/\S+/g, (a) => `\0${addresses.push(a) - 1}\0`);
  const cut = (m: RegExpExecArray) => (text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`);

  const priority = /(?:^|\s)!(high|medium|low|[123]|!{1,2})(?=\s|$)/i.exec(text);
  if (priority) cut(priority);
  const list = /(?:^|\s)~(?:"([^"]+)"|([\p{L}\p{N}_-]+))(?=\s|$)/u.exec(text);
  if (list) cut(list);

  let due: Date | null = null;
  let time: string | null = null;
  if (!skipDate) {
    for (const [pattern, read] of DATES) {
      const m = pattern.exec(text);
      const date = m && read(m, now);
      if (!m || !date || Number.isNaN(date.getTime())) continue;
      due = date;
      cut(m);
      break;
    }
    const clock = /(?:\b(?:at|by) )?\b(?:(1[0-2]|0?[1-9])(?::([0-5]\d))? ?([ap])\.?m\b\.?|([01]?\d|2[0-3]):([0-5]\d)(?![:\d]))/i.exec(text);
    if (clock) {
      const [, hour, minutes, half, hour24, minutes24] = clock;
      const hours = hour ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour24);
      time = `${pad(hours)}:${minutes ?? minutes24 ?? "00"}`;
      cut(clock);
      // Only a time: the next time that it is this late.
      due ??= time > `${pad(now.getHours())}:${pad(now.getMinutes())}` ? now : addDays(now, 1);
    }
  }
  return {
    title: text.replace(/\0(\d+)\0/g, (_, i) => addresses[Number(i)]).replace(/\s+/g, " ").trim(),
    due: due && isoDay(due),
    time,
    priority: priority ? PRIORITIES[priority[1].toLowerCase()] : null,
    list: list ? (list[1] ?? list[2]) : null,
  };
}
