// The file of a list has a line for each of its tasks that is a note: a box and a link with the title. All else is in the note.

import { key, stem } from "@/lib/vault/paths";
import { appendTask, boxOf, changeLine, cutTask, type Status, tasksOf } from "./lines";

export interface Listed {
  path: string;
  status: Status;
  /** Its path until now, when it got another one. */
  before?: string;
}

const LINK = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/;
/** The note that a line is for, if it is only there to show it. */
export function linkedNote(text: string): string | null {
  const target = LINK.exec(text)?.[1].trim();
  return target ? (/\.md$/i.test(target) ? target : `${target}.md`) : null;
}
/** With its whole path: another note can have the same name. */
export const linkTo = (path: string) => `[[${path.replace(/\.md$/i, "")}|${stem(path)}]]`;

/** In the file of a list, the name of the note counts, too, because a folder can have got another name. In other notes only the whole path does. */
export function noteOfLine<T extends { path: string; before?: string }>(text: string, notes: T[], inOtherNote = false): T | undefined {
  const target = linkedNote(text);
  if (!target) return undefined;
  const is = (path: string | undefined) => path !== undefined && key(path) === key(target);
  const exact = notes.find((n) => is(n.path) || is(n.before));
  return exact || inOtherNote ? exact : notes.find((n) => key(stem(n.path)) === key(stem(target)));
}

/**
 * The text of the file with a line for each of these notes, which are its tasks or some of them. Everything else stays as it is.
 * @param isGone Notes that were deleted or are in another list, so that their lines go, too.
 * @param inOtherNote It is not the file of a list: only lines that are there already follow their tasks.
 */
export function syncList(source: string, notes: Listed[], isGone: (path: string) => boolean = () => false, inOtherNote = false): string {
  const seen = new Set<Listed>();
  const changes = tasksOf(source).map(({ text }) => {
    const note = noteOfLine(text, notes, inOtherNote);
    if (note && (inOtherNote || !seen.has(note))) {
      seen.add(note);
      return { note };
    }
    const target = linkedNote(text);
    return note || (target && isGone(target)) ? "cut" : null;
  });
  let next = source;
  // From the end, so that the numbers of those above stay right.
  for (let i = changes.length - 1; i >= 0; i--) {
    const change = changes[i];
    if (change === "cut") {
      const cut = cutTask(next, i);
      // What someone wrote below it is not thrown away.
      if (cut && !cut.block.includes("\n")) next = cut.rest;
    } else if (change) {
      const { path, status } = change.note;
      next = changeLine(next, i, (t) => ({ status, text: key(linkedNote(t.text)!) === key(path) ? t.text : t.text.replace(LINK, () => linkTo(path)) })) ?? next;
    }
  }
  if (inOtherNote) return next;
  for (const note of notes) if (!seen.has(note)) next = appendTask(next, `- ${boxOf(note.status)} ${linkTo(note.path)}`);
  return next;
}
