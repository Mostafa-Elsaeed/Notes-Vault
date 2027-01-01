import { useSyncExternalStore } from "react";
import { isOn, subscribeFeatures } from "@/lib/features";
import { api, ApiError, type AiRun, type AiStatus } from "@/lib/api";

// AI actions on a note: running them, and working out what the note would look like with the result.

// ---------- is AI available? ----------

let status: AiStatus | null = null;
const listeners = new Set<() => void>();
export const subscribeAiStatus = (fn: () => void) => {
  listeners.add(fn);
  const stop = subscribeFeatures(fn);
  return () => {
    stop();
    listeners.delete(fn);
  };
};

/** As if the admin had turned it off, when the user has. The same object as long as nothing changes. */
let hidden: { of: AiStatus; as: AiStatus } | null = null;
export function getAiStatus(): AiStatus | null {
  if (!status || isOn("ai")) return status;
  if (hidden?.of !== status) hidden = { of: status, as: { ...status, mode: "off", available: false } };
  return hidden.as;
}
export const useAiStatus = () => useSyncExternalStore(subscribeAiStatus, getAiStatus, () => null);

export async function refreshAiStatus() {
  status = await api.ai.status();
  for (const fn of listeners) fn();
}

export const unavailableText = (mode: string) =>
  mode === "off"
    ? "AI is turned off on this server."
    : mode === "shared"
      ? "The admin of this server has not set up AI yet."
      : "Add your own AI key to use this.";

/** Characters of notes that go with a question. Models on the user's own computer often take far less text. */
export const notesRoom = () => (status?.provider === "custom" ? 16_000 : 60_000);

// ---------- running an action ----------

/** Streams the answer, calling onText with everything received so far. Rejects unless the answer is complete. */
export async function runAi(run: AiRun, onText: (text: string) => void, signal: AbortSignal): Promise<string> {
  return readAnswer(await api.ai.run(run, signal), onText);
}

/** Reads the server's answer stream: one JSON object per line. */
export async function readAnswer(response: Response, onText: (text: string) => void): Promise<string> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  let pending = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (pending + value).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      if (!line) continue; // the server's sign of life while the model thinks
      const chunk = JSON.parse(line) as { text?: string; error?: string; done?: boolean };
      if (chunk.error) throw new ApiError(502, chunk.error);
      if (chunk.done) return text;
      if (chunk.text) {
        text += chunk.text;
        onText(text);
      }
    }
  }
  throw new ApiError(0, "The connection was lost in the middle of the answer. Try again.");
}

/** Removes what some models add around an answer: their reasoning, and a code fence around all of it. */
export function cleanAnswer(answer: string, original: string) {
  let text = answer.replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, "").trim();
  const fence = /^(`{3,})(?:markdown|md)?[ \t]*\n([\s\S]*)\n\1$/.exec(text);
  if (fence && !fence[2].includes(fence[1]) && !original.trimStart().startsWith("```")) text = fence[2].trim();
  return text;
}

// ---------- putting the result into the note ----------

export interface Range {
  from: number;
  to: number;
}

export const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** The note without its properties: what an action works on when nothing is selected. */
export function bodyRange(note: string): Range {
  return { from: FRONTMATTER.exec(note)?.[0].length ?? 0, to: note.length };
}

/** Replaces a part of the note, keeping the blank space around it. */
export function applyRewrite(note: string, { from, to }: Range, result: string) {
  const old = note.slice(from, to);
  const lead = /^\s*/.exec(old)![0];
  const tail = /\s*$/.exec(old.slice(lead.length))![0];
  return note.slice(0, from) + lead + result + tail + note.slice(to);
}

/** Adds the summary as a callout: above the selection, or at the top of the note (below its title). */
export function applySummary(note: string, { from }: Range, selected: boolean, summary: string) {
  let at = selected ? note.lastIndexOf("\n", from - 1) + 1 : from;
  if (!selected) at += /^\s*# .*(\r?\n|$)/.exec(note.slice(from))?.[0].length ?? 0;
  const callout = ["[!summary] Summary", ...summary.split(/\r?\n/)].map((l) => `> ${l}`.trimEnd()).join("\n");
  return join(note.slice(0, at), callout, note.slice(at));
}

export function applyActionItems(note: string, items: string) {
  return `${join(note, `## Action items\n\n${items}`, "")}\n`;
}

/** Puts a block between two parts with one blank line on each side. */
function join(before: string, block: string, after: string) {
  const start = before === "" || /\n\r?\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const end = after === "" || /^\r?\n/.test(after) ? (after ? "\n" : "") : "\n\n";
  return before + start + block + end + after;
}

/** The usable, new tags in an answer such as "#Travel plans, food". */
export function parseTags(answer: string, existing: string[]) {
  const seen = new Set(existing.map((t) => t.replace(/^#/, "").toLowerCase()));
  const tags: string[] = [];
  for (const part of answer.split(/[,\n]/)) {
    const tag = part
      .trim()
      .replace(/^[-*#\s]+/, "")
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}\p{M}_/-]/gu, "")
      .slice(0, 50);
    if (!/[^\d/_-]/.test(tag) || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags.slice(0, 10);
}

/** Adds tags to the note's properties, leaving every other property exactly as it is. */
export function applyTags(note: string, tags: string[]) {
  if (tags.length === 0) return note;
  const block = (all: string[], name = "tags") => [`${name}:`, ...all.map((t) => `  - ${t}`)].join("\n");
  const match = FRONTMATTER.exec(note);
  if (!match) return `---\n${block(tags)}\n---\n${note}`;

  const properties = match[1] ?? "";
  const start = note.indexOf("\n") + 1;
  const old = /^(tags?)[ \t]*:([^\r\n]*)((?:\r?\n[ \t]*-[ \t][^\r\n]*)*)/m.exec(properties);
  if (!old) return `${note.slice(0, start)}${properties}${block(tags)}\n${note.slice(start + properties.length)}`;

  const inline = old[2].trim().replace(/^\[(.*)\]$/, "$1").split(/[\s,]+/);
  const listed = old[3].split(/\r?\n/).map((l) => l.replace(/^[ \t]*-[ \t]+/, "").trim());
  // Kept as written, quotes included.
  const all = [...inline, ...listed].filter(Boolean);
  const at = start + old.index;
  return note.slice(0, at) + block([...all, ...tags], old[1]) + note.slice(at + old[0].length);
}
