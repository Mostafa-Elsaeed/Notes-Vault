// How long before a task its reminder comes, written as "10m", "1h10m" or "1y3mo2d": see length.ts.

import { addLength, endings as endingsOf, HOUR_OR_MINUTE, isInDays, lengthParts, LONG_UNIT, sayLength, SIGNS, writeLength } from "./length";

export const AT_ITS_TIME = "0m";

const UNIT = `(?:${LONG_UNIT}|${HOUR_OR_MINUTE})`;
/** After a "^". A number alone is minutes, also after hours: "1h30". */
export const EARLY = String.raw`\d{1,3}(?: ?${UNIT}(?:[ ^]?\d{1,3}${UNIT})*(?:(?<=h)\d{1,2})?)?`;
export const EARLY_WORDS = String.raw`\d{1,3} ?${UNIT}(?:(?:,? and|,)? ?\d{1,3} ?${UNIT})*`;
/** As it is in the line of a task. */
export const EARLY_SHORT = String.raw`(?:\d{1,3}(?:mo|[ywdhm]))+`;

/** The same length is always written the same: "90 min" is "1h30m". */
export const readEarly = (text: string) => writeLength(lengthParts(text)) || AT_ITS_TIME;
/** What someone wrote, with or without the "^" and "before"; null when it is no length. */
export function understandEarly(text: string): string | null {
  const m = new RegExp(String.raw`^\^?\s*(${EARLY}|${EARLY_WORDS})(?: before)?$`, "i").exec(text.trim());
  return m && readEarly(m[1]);
}
/** "1 hour 10 minutes before" */
export const beforeLabel = (early: string) => `${sayLength(lengthParts(early)) || "0 minutes"} before`;
/** Only days and longer: those are for tasks without a time, too. */
export const isWholeDays = isInDays;
export const before = (at: Date, early: string): Date => addLength(at, early, -1);
/** A reminder is not that exact. */
export const endings = (typed: string) => endingsOf(typed, SIGNS.filter((s) => s !== "s"));
