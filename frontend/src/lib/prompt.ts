// What was typed in the command prompt: something to do, such as "habit Read every day", a sum, or words to look for.

import { calculate } from "@/lib/formulas";
import { tagsOf, type Task, withDue } from "@/lib/tasks/format";
import { habitOf, isHabit } from "@/lib/tasks/habits";
import type { Quick } from "@/lib/tasks/quick";
import type { Mark } from "@/lib/tasks/typedText";
import { SYMBOLS, type Typed } from "@/lib/tasks/suggest";
import type { TaskItem } from "@/lib/tasks/vault";
import type { Direction, Side } from "@/lib/tiles";

/** Something to make or to look for, or what to do with something that is there. */
export type Doing = "task" | "habit" | "note" | "today" | "search" | "done" | "delete" | "move" | "rename" | "ask";

const FIRST_WORDS: Record<string, Doing> = { task: "task", todo: "task", habit: "habit", note: "note", today: "today", search: "search", find: "search", done: "done", check: "done", tick: "done", delete: "delete", move: "move", rename: "rename", ask: "ask", ai: "ask" };
/** They have something to choose from as soon as they are written. */
const WITH_LIST = new Set<Doing>(["done", "delete", "move"]);

/** The first word can say what the rest is. `from` is where that begins. */
export function readPrompt(text: string): { doing: Doing | null; rest: string; from: number } {
  const m = /^\s*(\p{L}+)(?::\s*|\s+)/u.exec(text);
  const word = m && Object.hasOwn(FIRST_WORDS, m[1].toLowerCase()) ? FIRST_WORDS[m[1].toLowerCase()] : null;
  const doing = word && (text.trim().length > m![0].trim().length || WITH_LIST.has(word)) ? word : null;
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

/** Fuzzy match like Obsidian's prompts: every query character must appear in order. Lower score is better. */
export function fuzzyScore(query: string, text: string): number | null {
  const typed = query.trim().toLowerCase();
  const q = typed.replace(/\s+/g, "");
  const t = text.toLowerCase();
  if (!q) return 0;
  let score = 0;
  let last = -1;
  for (const ch of q) {
    const i = t.indexOf(ch, last + 1);
    if (i < 0) return null;
    score += i - last - 1;
    last = i;
  }
  // Names have spaces, too: "hut list" is all of "Hut list".
  return score + (t.startsWith(q) || t.startsWith(typed) ? -100 : t.includes(q) || t.includes(typed) ? -50 : 0);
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

/** What a task is after something was written about it: "@friday !high" changes its day and priority, "Call Omar" its text, and "#home" is one more tag. */
export function changedBy(task: Task, quick: Quick): Task {
  const words = quick.title.replace(/(?:^|\s)#[^\s#]+/g, "").trim();
  const tags = tagsOf(quick.title).filter((t) => !tagsOf(task.body).includes(t));
  const body = words ? quick.title : [task.body, ...tags.map((t) => `#${t}`)].join(" ");
  const change = { time: quick.time, priority: quick.priority, remind: quick.remind, repeat: quick.repeat };
  const said = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== null));
  const next = { ...task, body, ...said };
  return quick.due ? withDue(next, quick.due) : next;
}

/** The same for one in its place: a habit with another rule begins on the first day of that. */
export function changedItem(item: TaskItem, quick: Quick, now: Date): Task {
  const task = changedBy(item.task, quick);
  return isHabit(item) && quick.repeat ? { ...task, due: habitOf(quick, quick.repeat, task.time, now).due } : task;
}

// ---------- tiles ----------

export interface TileName {
  name: string;
  /** Where it is in the text. */
  from: number;
  to: number;
}

/** "Ant | Rome, Tasks": Ant on the left, Rome above Tasks on the right. Null without a "|". The last name can still be empty. */
export function tilesIn(text: string): TileName[][] | null {
  if (!text.includes("|")) return null;
  let at = 0;
  return text.split("|").map((column) => {
    const names = column.split(",").map((part) => {
      const name = part.trim();
      const from = at + part.length - part.trimStart().length;
      at += part.length + 1;
      return { name, from, to: from + name.length };
    });
    return names;
  });
}

const NUMBERS = ["two", "three", "four", "five", "six", "seven", "eight", "nine"];
const SHAPES = { column: "columns", row: "rows", grid: "grid", main: "main" } as const;
export type Shape = (typeof SHAPES)[keyof typeof SHAPES];

/** "3 columns", "two rows", "grid" or "main", for the tabs that are open. */
export function shapeIn(text: string): { shape: Shape; count: number | null } | null {
  const m = new RegExp(String.raw`^(?:tiles?\s+)?(?:(?:in|as)\s+)?(?:([2-9]|${NUMBERS.join("|")})\s+)?(column|row|grid|main)s?$`, "i").exec(text.trim());
  if (!m) return null;
  const word = m[1]?.toLowerCase();
  return { shape: SHAPES[m[2].toLowerCase() as keyof typeof SHAPES], count: word ? Number(word) || NUMBERS.indexOf(word) + 2 : null };
}

/** The columns for a shape. */
export function shaped<T>(all: T[], shape: Shape): T[][] {
  if (shape === "columns") return all.map((x) => [x]);
  if (shape === "rows") return [all];
  if (shape === "main") return all.length > 1 ? [[all[0]], all.slice(1)] : [all];
  const columns = Math.ceil(Math.sqrt(all.length));
  return Array.from({ length: columns }, (_, c) => all.filter((_, i) => i % columns === c));
}

const PARTS: Record<string, number> = { half: 1 / 2, third: 1 / 3, "two thirds": 2 / 3, quarter: 1 / 4, "three quarters": 3 / 4 };
const SIDES: Record<string, Side> = { left: "left", right: "right", top: "up", bottom: "down" };

/** "Left half" and "bottom 40%" put the active tile there, "60%" and "height 30%" only give it that size. */
export function roomIn(text: string): { side: Side; share: number } | { dir: Direction; share: number } | null {
  const said = text.trim().toLowerCase().replace(/-/g, " ");
  const percent = (n: string) => (Number(n) >= 15 && Number(n) <= 85 ? Number(n) / 100 : null);
  const side = /^(left|right|top|bottom) (?:(half|third|two thirds|quarter|three quarters)|(\d{2}) ?%)$/.exec(said);
  if (side) {
    const share = side[2] ? PARTS[side[2]] : percent(side[3]);
    return share ? { side: SIDES[side[1]], share } : null;
  }
  const size = /^(?:(width|wide|height|high|tall) )?(\d{2}) ?%(?: (wide|high|tall))?$/.exec(said);
  const share = size && percent(size[2]);
  return share ? { dir: /^(?:h|t)/.test(size[1] ?? size[3] ?? "") ? "column" : "row", share } : null;
}

/** "Save this layout as Work" and "save layout Work". Null for anything else. */
export const layoutToSave = (text: string) => /^save (?:this |the )?(?:layout|tiles) (?:as )?(?!as$)(.+)$/i.exec(text.trim())?.[1].trim() ?? null;

/** More words for commands, as they come to mind. */
const WORDS: [RegExp, string][] = [
  [/^tiles:go-/, "focus"],
  [/^tiles:move-/, "move arrange exchange"],
  [/^tiles:new$/, "split add"],
  [/^tiles:close$/, "remove"],
  [/^tiles:zoom$/, "full screen maximize fullscreen"],
  [/^tiles:turn$/, "rotate flip horizontal vertical"],
  [/^tiles:grow/, "bigger grow wider resize"],
  [/^tiles:shrink/, "shrink narrower resize"],
  [/^tiles:even$/, "equal even balance size resize"],
  [/^tiles:send-/, "move send"],
  [/^theme:toggle$/, "theme night day black white"],
  [/^view:(?:larger|smaller)$/, "font size zoom bigger"],
  [/^app:toggle-|^tiles:bars$/, "hide show toggle panel bar"],
  [/^vault:open:/, "switch go"],
];
export const wordsOf = (id: string) => WORDS.filter(([ids]) => ids.test(id)).map(([, words]) => words).join(" ");
