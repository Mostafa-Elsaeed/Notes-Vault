// What an AI proposes to do, as it is written at the end of its answer: see AiPrompts.cs for the instructions it gets.

export const KINDS = ["task", "habit", "change", "done", "delete", "note", "append", "today", "edit", "move"] as const;
export type Kind = (typeof KINDS)[number];

/** All fields are texts of the AI, and not checked yet: see plan.ts. */
export interface Action {
  do: Kind;
  fields: Record<string, string>;
  tags: string[];
}

export interface Answer {
  /** What it says, without the actions. */
  text: string;
  actions: Action[];
  /** How many could not be read. */
  broken: number;
  /** The actions are still being written. */
  isOpen: boolean;
}

const MOST = 50;
const BLOCK = /(?:^|\n)[ \t]*(`{3,}|~{3,})[ \t]*quanta[ \t]*(?:\n([\s\S]*?))?(\n[ \t]*\1[ \t]*(?=\n|$)|$)/g;
/** The start of a block that is not there yet. */
const BEGINNING = /(?:^|\n)[ \t]*(?:`{1,}|~{1,})[ \t]*(?:q|qu|qua|quan|quant)?$/;

export function readAnswer(answer: string, isRunning = false): Answer {
  const found: Answer = { text: "", actions: [], broken: 0, isOpen: false };
  found.text = answer.replace(BLOCK, (_, _fence: string, body = "", end: string) => {
    found.isOpen ||= isRunning && !end;
    for (const text of objectsIn(body)) {
      const action = actionOf(text);
      if (action) found.actions.push(action);
      else found.broken++;
    }
    return "";
  });
  if (isRunning) found.text = found.text.replace(BEGINNING, "");
  found.text = found.text.trim();
  found.broken += Math.max(0, found.actions.length - MOST);
  found.actions = found.actions.slice(0, MOST);
  return found;
}

/** Every {…} in a text, one per line or not. Line breaks in a string, which JSON does not allow, are taken as such. */
function objectsIn(text: string): string[] {
  const all: string[] = [];
  let now = "";
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const sign = text[i];
    if (inString) {
      if (sign === "\\") now += sign + (text[++i] ?? "");
      else if (sign === "\n") now += "\\n";
      else if (sign === "\t") now += "\\t";
      else if (sign !== "\r") now += sign;
      if (sign === '"') inString = false;
      continue;
    }
    if (sign === "{") depth++;
    if (!depth) continue;
    now += sign;
    if (sign === '"') inString = true;
    if (sign === "}" && --depth === 0) {
      all.push(now);
      now = "";
    }
  }
  return all;
}

/** One of them, as it is written: {"do":"task","title":"Call Omar"}. */
export function actionOf(text: string): Action | null {
  let read: Record<string, unknown>;
  try {
    read = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = KINDS.find((k) => k === read.do);
  if (!kind) return null;
  const fields = Object.fromEntries(Object.entries(read).flatMap(([name, value]) => (name !== "do" && name !== "tags" && (typeof value === "string" || typeof value === "number") ? [[name, String(value)]] : [])));
  const tags = (Array.isArray(read.tags) ? read.tags : String(read.tags ?? "").split(",")).map((t) => String(t).trim().replace(/^#/, "").replace(/\s+/g, "-")).filter(Boolean);
  return { do: kind, fields, tags };
}
