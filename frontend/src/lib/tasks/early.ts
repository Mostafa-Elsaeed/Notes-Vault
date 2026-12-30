// When the reminder of a task comes: how long before it, written as "10m", "1h10m" or "1y3mo2d" (see length.ts), or again and again
// from its time on, written as "every 15m".

import { addLength, endings as endingsOf, HOUR_OR_MINUTE, isInDays, lengthParts, LONG_UNIT, sayLength, SIGNS, writeLength } from "./length";

export const AT_ITS_TIME = "0m";

const UNIT = `(?:${LONG_UNIT}|${HOUR_OR_MINUTE})`;
/** After a "^". A number alone is minutes, also after hours: "1h30". */
export const EARLY = String.raw`\d{1,3}(?: ?${UNIT}(?:[ ^]?\d{1,3}${UNIT})*(?:(?<=h)\d{1,2})?)?`;
export const EARLY_WORDS = String.raw`\d{1,3} ?${UNIT}(?:(?:,? and|,)? ?\d{1,3} ?${UNIT})*`;
/** As it is in the line of a task. */
export const EARLY_SHORT = String.raw`(?:every )?(?:\d{1,3}(?:mo|[ywdhm]))+`;

const AGAIN = /^every\b[:\s]*/i;
/** The length between two reminders, or null for one that only comes once. */
export const againOf = (remind: string | null) => (remind && AGAIN.test(remind) ? remind.replace(AGAIN, "") : null);

/** The same length is always written the same: "90 min" is "1h30m". */
export function readEarly(text: string) {
  const length = writeLength(lengthParts(text));
  return !length ? AT_ITS_TIME : AGAIN.test(text) ? `every ${length}` : length;
}
/** What someone wrote, with or without the "^" and "before", or with "every"; null when it is no length. */
export function understandEarly(text: string): string | null {
  const m = new RegExp(String.raw`^\^?\s*((?:every[:\s]\s?)?(?:${EARLY}|${EARLY_WORDS}))(?: before)?$`, "i").exec(text.trim());
  return m && readEarly(m[1]);
}
/** "1 hour 10 minutes before" */
export const beforeLabel = (early: string) => `${sayLength(lengthParts(early)) || "0 minutes"} before`;
/** Only days and longer: those are for tasks without a time, too. */
export const isWholeDays = isInDays;
export const before = (at: Date, early: string): Date => addLength(at, early, -1);
/** A reminder is not that exact. */
export const endings = (typed: string) => endingsOf(typed, SIGNS.filter((s) => s !== "s"));
