// What someone who is not signed in gets to see.

import type { AuthOptions } from "./api";

export type Way = "demo" | "register" | "login";

/** How a visitor can start, the best way first. */
export const waysIn = ({ demo, allowRegistration }: AuthOptions): Way[] => [...(demo ? (["demo"] as const) : []), ...(allowRegistration ? (["register"] as const) : []), "login"];

/** "5 hours", "20 minutes": how long a demo is still there. */
export function timeLeft(until: number, now: number) {
  const minutes = Math.max(0, Math.round((until - now) / 60_000));
  const [value, unit] = minutes >= 90 ? [Math.round(minutes / 60), "hour"] : [minutes, "minute"];
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

/** An event that tells the page "/" to look again who is signed in: a demo can start while its landing page is open. */
export const SIGNED_IN = "quanta:signed-in";
