// The tasks in the text of a note, in the order in which the reading view has their boxes.

export interface Task {
  /** Counted from 0. */
  line: number;
  done: boolean;
  text: string;
}

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

export function tasksOf(source: string): Task[] {
  const tasks: Task[] = [];
  let fence = false;
  source.split("\n").forEach((text, line) => {
    if (/^\s*(```|~~~)/.test(text)) fence = !fence;
    const m = fence ? null : TASK.exec(text);
    if (m) tasks.push({ line, done: m[2] !== " ", text: text.slice(m[0].length).trim() });
  });
  return tasks;
}

/** Ticks a task or opens it again; null when there is no such task. */
export function toggleTask(source: string, index: number): string | null {
  const task = tasksOf(source)[index];
  if (!task) return null;
  const lines = source.split("\n");
  lines[task.line] = lines[task.line].replace(TASK, (_, before, mark, after) => before + (mark === " " ? "x" : " ") + after);
  return lines.join("\n");
}
