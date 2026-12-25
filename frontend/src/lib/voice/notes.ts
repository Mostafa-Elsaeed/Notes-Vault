import { basename, isMarkdown, join, key, parentOf, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

// Where recordings and their text go in the vault.

export const RECORDINGS = "Recordings";

const two = (n: number) => String(n).padStart(2, "0");
export const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

/** "2026-12-25 15.35": names cannot have a colon. */
export const recordingName = (startedAt: number) => `${day(new Date(startedAt))} ${clock(new Date(startedAt)).replace(":", ".")}`;

export function soundExtension(type: string) {
  if (type.includes("webm")) return "webm";
  return type.includes("ogg") ? "ogg" : "m4a";
}

/**
 * The daily note, as Obsidian's core plugin names it: a note with the date as its name that exists already, or a new one in
 * the folder that the plugin's settings give.
 *
 * @param settings The text of .obsidian/daily-notes.json.
 */
export function dailyNote(vault: Pick<VaultStore, "getMarkdownFiles">, settings: string, date = new Date()): string {
  let options: { folder?: string; format?: string } = {};
  try {
    options = JSON.parse(settings) ?? {};
  } catch {
    /* damaged settings: use the defaults */
  }
  const format = options.format && /^(?:YYYY|MM|DD|[-_. /])+$/.test(options.format) ? options.format : "YYYY-MM-DD";
  const name = format.replaceAll("YYYY", String(date.getFullYear())).replaceAll("MM", two(date.getMonth() + 1)).replaceAll("DD", two(date.getDate()));
  const path = join((options.folder ?? "").replace(/^\/+|\/+$/g, ""), `${name}.md`);
  const notes = vault.getMarkdownFiles();
  return (
    notes.find((n) => key(n.path) === key(path)) ??
    notes.filter((n) => key(basename(n.path)) === key(basename(path))).sort((a, b) => a.path.length - b.path.length)[0] ?? { path }
  ).path;
}

/** Marks where the text of a recording goes. The server knows this form, too (VoiceService.Placeholder). */
export const placeholder = (id: string) => `<!--voice:${id}-->`;

export const waitingLine = (id: string) => `*Transcribing…* ${placeholder(id)}`;

export function append(note: string, block: string) {
  const text = note.trimEnd();
  return `${text ? `${text}\n\n` : ""}${block}\n`;
}

/** Puts the text in place of the line with the placeholder; null when that is not there any more. */
export function insertText(note: string, id: string, text: string): string | null {
  const at = note.toLowerCase().indexOf(placeholder(id).toLowerCase());
  if (at < 0) return null;
  const start = note.lastIndexOf("\n", at) + 1;
  const next = note.indexOf("\n", at);
  return note.slice(0, start) + text + (next < 0 ? "" : note.slice(next));
}

/** Without the placeholder, and without the empty lines that it leaves. */
export function removePlaceholder(note: string, id: string): string | null {
  const text = insertText(note, id, "\0");
  return text === null ? null : text.replace(/\n*\0/, "");
}

export const canHoldText = (vault: VaultStore, path: string | null): path is string =>
  !!path && isMarkdown(path) && vault.exists(path) && vault.lockOf(path) === null;

export const besideRecording = (audio: string) => join(parentOf(audio), `Voice note ${stem(audio)}.md`);
