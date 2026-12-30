// The tasks in the text of a note, in the order in which the reading view has their boxes.

/** "todo", "doing", "done", or the name of one that the vault has itself: see statuses.ts. */
export type Status = string;
type BoxStatus = "todo" | "doing" | "done";
const BOXES: Record<string, BoxStatus> = { todo: "todo", doing: "doing", done: "done" };
export const isOwnStatus = (status: Status) => !Object.hasOwn(BOXES, status);
/** A box only knows three. A status of the vault itself is one that was begun. */
export const inBox = (status: Status): BoxStatus => (isOwnStatus(status) ? "doing" : BOXES[status]);
/** The status with this name, which can be in quotes. Null when it can be none. */
export function statusIn(name: string): Status | null {
  const text = name.replace(/^"|"$/g, "").trim();
  const usual = text.toLowerCase().replace(/\s/g, "");
  return isOwnStatus(usual) ? (/["\n]/.test(text) ? null : text || null) : usual;
}

export interface TaskLine {
  /** Counted from 0. */
  line: number;
  status: Status;
  text: string;
  /** The task it is a part of, counted from 0; null for one that stands alone. */
  parent: number | null;
}

/** "[/]" is one that was begun, as in many themes and plugins of Obsidian. */
const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX]|\/(?=\](?:\s|$)))(\])/;
const SIGNS: Record<BoxStatus, string> = { todo: " ", doing: "/", done: "x" };
const statusOf = (sign: string): Status => (sign === " " ? "todo" : sign === "/" ? "doing" : "done");
/** The box of a new task. */
export const boxOf = (status: Status) => `[${SIGNS[inBox(status)]}]`;
const indentOf = (line: string) => /^\s*/.exec(line)![0].replaceAll("\t", "    ").length;

export function tasksOf(source: string): TaskLine[] {
  const tasks: TaskLine[] = [];
  let fence = false;
  // The tasks that the next one can be a part of, from the outside to the inside.
  let above: { index: number; indent: number }[] = [];
  source.split("\n").forEach((text, line) => {
    if (/^\s*(```|~~~)/.test(text)) fence = !fence;
    if (fence || !text.trim()) return;
    const indent = indentOf(text);
    above = above.filter((a) => a.indent < indent);
    const m = TASK.exec(text);
    if (!m) return;
    tasks.push({ line, status: statusOf(m[2]), text: text.slice(m[0].length).trim(), parent: above.at(-1)?.index ?? null });
    above.push({ index: tasks.length - 1, indent });
  });
  return tasks;
}

/** Changes the box and the text of a task; null when there is no such task. */
export function changeLine(source: string, index: number, change: (task: TaskLine) => { status: Status; text: string }): string | null {
  const task = tasksOf(source)[index];
  if (!task) return null;
  const lines = source.split("\n");
  const [box, before, mark, after] = TASK.exec(lines[task.line])!;
  const next = change(task);
  const end = lines[task.line].endsWith("\r") ? "\r" : "";
  const rest = next.text === task.text ? lines[task.line].slice(box.length) : ` ${next.text}${end}`;
  lines[task.line] = before + (inBox(next.status) === task.status ? mark : SIGNS[inBox(next.status)]) + after + rest;
  return lines.join("\n");
}

/** Ticks a task or opens it again. */
export const toggleTask = (source: string, index: number) => changeLine(source, index, (t) => ({ status: t.status === "done" ? "todo" : "done", text: t.text }));

/** The line after a task and everything that is further in below it. */
function endOf(lines: string[], from: number) {
  const indent = indentOf(lines[from]);
  let end = from + 1;
  for (let i = end; i < lines.length && (!lines[i].trim() || indentOf(lines[i]) > indent); i++) if (lines[i].trim()) end = i + 1;
  return end;
}

/** Adds a part at the end of a task, as far in as the others. */
export function addPart(source: string, index: number, text: string): string | null {
  const tasks = tasksOf(source);
  const task = tasks[index];
  if (!task) return null;
  const lines = source.split("\n");
  const part = tasks.find((t) => t.parent === index);
  const space = part ? /^\s*/.exec(lines[part.line])![0] : `${/^\s*/.exec(lines[task.line])![0]}  `;
  lines.splice(endOf(lines, task.line), 0, `${space}- ${boxOf("todo")} ${text}`);
  return lines.join("\n");
}

/** Takes a task out, with everything that is further in below it. `block` starts at the left edge. @param instead A line for its place. */
export function cutTask(source: string, index: number, instead?: string): { rest: string; block: string } | null {
  const task = tasksOf(source)[index];
  if (!task) return null;
  const lines = source.split("\n");
  const end = endOf(lines, task.line);
  const space = /^\s*/.exec(lines[task.line])![0];
  const block = lines.splice(task.line, end - task.line, ...(instead === undefined ? [] : [space + instead])).map((l) => (l.startsWith(space) ? l.slice(space.length) : l).trimEnd());
  return { rest: lines.join("\n"), block: block.join("\n") };
}

/** Puts a task at the end of a note. */
export function appendTask(source: string, block: string) {
  const text = source.trimEnd();
  if (!text) return `${block}\n`;
  const last = text.slice(text.lastIndexOf("\n") + 1);
  // After a list it goes on, after other text it needs an empty line.
  return `${text}${/^\s*(?:[-*+]|\d+[.)])\s/.test(last) ? "\n" : "\n\n"}${block}\n`;
}
