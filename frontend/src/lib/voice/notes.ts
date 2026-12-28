import { isoDay, pad } from "@/lib/days";
import { isMarkdown, join, parentOf, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

// Where recordings and their text go in the vault.

export const RECORDINGS = "Recordings";

export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "2026-12-25 15.35": names cannot have a colon. */
export const recordingName = (startedAt: number) => `${isoDay(new Date(startedAt))} ${clock(new Date(startedAt)).replace(":", ".")}`;

export function soundExtension(type: string) {
  if (type.includes("webm")) return "webm";
  return type.includes("ogg") ? "ogg" : "m4a";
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
