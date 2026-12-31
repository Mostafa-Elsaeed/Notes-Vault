// Days as they are written in notes ("2026-12-28"), and the page of a month.

export const pad = (n: number) => String(n).padStart(2, "0");
/** In the time zone of the device, unlike toISOString */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The days on the page of a month, in whole weeks. @param firstDay 0 for Sunday. @param weeks Always that many, so that all months are as tall. */
export function monthDays(year: number, month: number, firstDay: number, weeks?: number): Date[] {
  const before = (new Date(year, month, 1).getDay() - firstDay + 7) % 7;
  const needed = Math.ceil((before + new Date(year, month + 1, 0).getDate()) / 7);
  return Array.from({ length: (weeks ?? needed) * 7 }, (_, i) => new Date(year, month, 1 - before + i));
}

/** 0 for Sunday. Saturday in much of the Arab world, Sunday in America, Monday in Europe. */
export function firstWeekday(language: string) {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The date of a written day. */
export const dateOf = (day: string) => new Date(`${day}T00:00`);

/** "Today", "Tomorrow", or the day in the language of the device, with the year when it is another one. */
export function dayLabel(day: string, now = new Date()) {
  const near = [-1, 0, 1].find((n) => isoDay(addDays(now, n)) === day);
  if (near !== undefined) return ["Yesterday", "Today", "Tomorrow"][near + 1];
  const date = dateOf(day);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

export const longDay = (day: Date) => day.toLocaleDateString(undefined, { weekday: "long" });

/** The same day of another month, or its last one when it is shorter. */
export function addMonths(d: Date, n: number) {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0);
  return new Date(last.getFullYear(), last.getMonth(), Math.min(d.getDate(), last.getDate()));
}

/** The day a key goes to in a calendar, or null if the key does not move. */
export function dayAfterKey(key: string, d: Date, firstDay: number): Date | null {
  const inWeek = (d.getDay() - firstDay + 7) % 7;
  switch (key) {
    case "ArrowLeft":
      return addDays(d, -1);
    case "ArrowRight":
      return addDays(d, 1);
    case "ArrowUp":
      return addDays(d, -7);
    case "ArrowDown":
      return addDays(d, 7);
    case "Home":
      return addDays(d, -inWeek);
    case "End":
      return addDays(d, 6 - inWeek);
    case "PageUp":
      return addMonths(d, -1);
    case "PageDown":
      return addMonths(d, 1);
    default:
      return null;
  }
}
