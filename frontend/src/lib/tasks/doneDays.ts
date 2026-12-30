// The note of a task that repeats stays the same note. Its properties keep the days on which it was done: "done: [2026-12-28, 2026-12-29]".
// What comes back on the same day can be done more often: "2026-12-29x3".

import { FRONTMATTER } from "@/lib/ai";

const DONE = /^done:[ \t]*\[([^\]\n]*)\][ \t]*$/m;
/** Almost three years of a daily habit. */
const MOST_DAYS = 1000;

/** How often it was done on each day. */
export const doneCounts = (source: string): Map<string, number> =>
  new Map([...(DONE.exec(FRONTMATTER.exec(source)?.[0] ?? "")?.[1] ?? "").matchAll(/(\d{4}-\d{2}-\d{2})(?:x(\d+))?/g)].map(([, day, n]) => [day, Number(n ?? 1)]));
export const doneDays = (source: string): string[] => [...doneCounts(source).keys()];

/** @param n How often it was done on that day then. */
export const withDoneDay = (source: string, day: string, n: number) => writeDoneDays(source, doneCounts(source).set(day, n));

export function writeDoneDays(source: string, counts: ReadonlyMap<string, number>): string {
  const top = FRONTMATTER.exec(source)?.[0];
  const line = `done: [${[...counts].filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)).slice(-MOST_DAYS).map(([day, n]) => (n > 1 ? `${day}x${n}` : day)).join(", ")}]`;
  if (!top) return `---\n${line}\n---\n${source}`;
  const next = DONE.test(top) ? top.replace(DONE, line) : top.replace(/^---[ \t]*\r?\n/, (start) => `${start}${line}\n`);
  return next + source.slice(top.length);
}
/** Whether the properties are only these days, and which prayer it is: nobody needs to see that as text. */
export const hasOnlyDoneDays = (top: string) => /^---[ \t]*\r?\n(?:(?:done:[ \t]*\[[^\]\n]*\]|prayer:[ \t]*\w+)[ \t]*\r?\n)+---\s*$/.test(top);
