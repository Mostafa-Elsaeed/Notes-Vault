// The time of a day. The app keeps it as "18:30", people write and read it as "6:30pm" or "18:30".

import { pad } from "@/lib/days";

/** "6:30pm", "18:30" and "7", as the app keeps it. Null for what is no time. */
export function readClock(text: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))? ?([ap])?\.?m?\.?$/i.exec(text.trim());
  if (!m || (!m[4] && /m/i.test(text))) return null;
  const [, hour, minutes = "00", seconds = "00", half] = m;
  const n = Number(hour);
  if (Number(minutes) > 59 || Number(seconds) > 59 || (half ? n < 1 || n > 12 : n > 23)) return null;
  return `${pad(half ? hourOf(n, half.toLowerCase() === "p") : n)}:${minutes}${Number(seconds) ? `:${seconds}` : ""}`;
}

/** The hour of the day for one from 1 to 12. */
export const hourOf = (hour: number, isAfternoon: boolean) => (hour % 12) + (isAfternoon ? 12 : 0);
export const isAfternoon = (time: string) => Number(time.slice(0, 2)) >= 12;
const half = (time: string) => [Number(time.slice(0, 2)) % 12 || 12, ...time.split(":").slice(1)].join(":");

/** As it is written in a note: "6:30pm". */
export const writeClock = (time: string) => `${half(time)}${isAfternoon(time) ? "pm" : "am"}`;
/** As it is shown in a field, in the way of the user's country. */
export const clockLabel = (time: string, halves: boolean) => (halves ? `${half(time)} ${isAfternoon(time) ? "PM" : "AM"}` : time);
export const hasHalves = (locale?: string) => new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 ?? false;
let here: boolean | null = null;
/** The one way that times are shown, for the device that is used. */
export const showTime = (time: string) => clockLabel(time, (here ??= hasHalves()));
