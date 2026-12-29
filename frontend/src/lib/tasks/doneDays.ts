// The note of a task that repeats stays the same note. Its properties keep the days on which it was done: "done: [2026-12-28, 2026-12-29]".

import { FRONTMATTER } from "@/lib/ai";

const DONE = /^done:[ \t]*\[([^\]\n]*)\][ \t]*$/m;
/** A year of a daily task and some more. */
const MOST_DAYS = 500;

export const doneDays = (source: string): string[] => DONE.exec(FRONTMATTER.exec(source)?.[0] ?? "")?.[1].match(/\d{4}-\d{2}-\d{2}/g) ?? [];

export function addDoneDay(source: string, day: string): string {
  const top = FRONTMATTER.exec(source)?.[0];
  const line = `done: [${[...new Set([...doneDays(source), day])].slice(-MOST_DAYS).join(", ")}]`;
  if (!top) return `---\n${line}\n---\n${source}`;
  const next = DONE.test(top) ? top.replace(DONE, line) : top.replace(/^---[ \t]*\r?\n/, (start) => `${start}${line}\n`);
  return next + source.slice(top.length);
}
/** Whether the properties are only these days, which nobody needs to see as text. */
export const hasOnlyDoneDays = (top: string) => /^---[ \t]*\r?\ndone:[ \t]*\[[^\]\n]*\][ \t]*\r?\n---\s*$/.test(top);
