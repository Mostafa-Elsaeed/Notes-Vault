// What was typed in the command prompt: something to do, such as "habit Read every day", a sum, or words to look for.

import { calculate } from "@/lib/formulas";
import type { Mark } from "@/lib/tasks/quick";
import { SYMBOLS, type Typed } from "@/lib/tasks/suggest";

export type Doing = "task" | "habit" | "note" | "today" | "search";

const FIRST_WORDS: Record<string, Doing> = { task: "task", todo: "task", habit: "habit", note: "note", today: "today", search: "search", find: "search" };

/** The first word can say what the rest is. `from` is where that begins. */
export function readPrompt(text: string): { doing: Doing | null; rest: string; from: number } {
  const m = /^\s*(\p{L}+)(?::\s*|\s+)(?=\S)/u.exec(text);
  const doing = m && Object.hasOwn(FIRST_WORDS, m[1].toLowerCase()) ? FIRST_WORDS[m[1].toLowerCase()] : null;
  const from = doing ? m![0].length : 0;
  return { doing, rest: text.slice(from), from };
}

const isSymbol = (sign: string) => (SYMBOLS as readonly string[]).includes(sign);
/** Words such as "tomorrow" can be in the name of anything. A symbol says that it is a task. */
export const hasSymbol = (text: string, marks: Mark[]) => marks.some((m) => isSymbol(text[m.from]));

/** The result of "12*3" or "=round(10/3, 2)"; null for what is not a sum. */
export function sumOf(text: string): string | null {
  const sum = text.trim().replace(/^=/, "");
  const isSum = text.trim().startsWith("=") ? sum.trim() !== "" : /^[\d.,\s()+\-*/^%]+$/.test(sum) && /\d[\s)%]*[+*/^][\s(-]*[\d.]/.test(sum) && !/^\d{1,4}\/\d{1,2}(?:\/\d{1,4})?$/.test(sum);
  if (!isSum) return null;
  // In a function, a comma is between two numbers. Otherwise it is only for the eye, as in "1,200".
  const plain = /\p{L}/u.test(sum) ? sum : sum.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const result = calculate({ align: [null], rows: [["x"], [`=${plain}`]] }).get("1,0");
  return result && !result.isError ? result.text : null;
}

/** Every word that was typed is the start of one in the name: "tile big" does not find "Tiles: Make this tile larger", "tile larg" does. */
export function matchesWords(query: string, name: string): boolean {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const wanted = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return wanted.length > 0 && wanted.every((w) => words.some((word) => word.startsWith(w)));
}

/** Whether what is after a symbol can stay as it is. Otherwise Enter completes it first: "~Ho" is not a new list when there is "Home". */
export function isFinished(typed: Typed, marks: Mark[], names: string[]): boolean {
  if (typed.symbol === "~") {
    const query = typed.query.trim().replace(/"/g, "").toLowerCase();
    if (names.some((n) => n.toLowerCase() === query)) return true;
    if (!query || names.some((n) => n.toLowerCase().startsWith(query))) return false;
  }
  return marks.some((m) => m.from === typed.from);
}
