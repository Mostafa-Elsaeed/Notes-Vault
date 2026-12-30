// Formulas about tables in other notes: "=[Note1].[Cards]!C5". Which note is meant is found as for a link.

import { isFormula } from "@/lib/formulas";
import { isNoteWord, type Note, type Notes } from "@/lib/tableNames";
import { changeCells, readTables } from "@/lib/tables";
import { isMarkdown, key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** What is needed of a vault. A public page knows only what the server listed for it. */
interface NoteSource {
  getFirstLinkpathDest(linkpath: string, sourcePath: string): { path: string } | undefined;
  cachedRead(path: string): string | undefined;
  /** The locked folder that a note is in. */
  lockOf?(path: string): string | null;
  readOnly?: boolean;
}

/** The tables of a note are read again only when its text is another one. */
const known = new WeakMap<NoteSource, Map<string, { text: string; note: Note }>>();
function read(vault: NoteSource, path: string, text: string): Note {
  if (!known.has(vault)) known.set(vault, new Map());
  const notes = known.get(vault)!;
  const before = notes.get(path);
  if (before?.text === text) return before.note;
  const note = { path, tables: text.includes("|") ? readTables(text) : [] };
  notes.set(path, { text, note });
  return note;
}

/** What is in a locked folder stays in it: the results of other notes can be seen by plugins. */
const isKept = (vault: NoteSource, path: string, from: string) => {
  const lock = vault.lockOf?.(path) ?? null;
  return lock !== null && lock !== vault.lockOf?.(from);
};

export const notesOf = (vault: NoteSource): Notes => ({
  find: (name, from) => {
    const path = vault.getFirstLinkpathDest(name, from)?.path;
    const text = path && isMarkdown(path) ? vault.cachedRead(path) : undefined;
    if (vault.readOnly && text === undefined) return "From a note that is not on this page"; // its name is not for visitors
    if (!path || !isMarkdown(path)) return `There is no note “${name}”`;
    if (isKept(vault, path, from)) return `“${name}” is in a locked folder`;
    return text === undefined ? `“${name}” cannot be read now` : read(vault, path, text);
  },
});

/** The same with a list to choose from, for whoever writes a formula. */
export const notesToChoose = (vault: VaultStore): Notes => ({
  ...notesOf(vault),
  list: (from) =>
    vault.getMarkdownFiles().flatMap(({ path }) => {
      if (key(path) === key(from) || isKept(vault, path, from)) return [];
      if (!read(vault, path, vault.cachedRead(path) ?? "").tables.length) return [];
      const name = vault.linkText(path, from);
      return isNoteWord(name) ? [name] : [];
    }),
});

// Texts in quotes come first, so that nothing in them is taken for a note.
const NOTE_IN = /"[^"]*"|“[^“”]*”|(?:\[([^\]]*)\]|([\p{L}_][\p{L}\p{M}\p{N}_]*))\.(?=(?:\[[^\]]*\]|[\p{L}\p{N}_][\p{L}\p{M}\p{N}_ ]*)!(?!=))/gu;

/** The same text with other names for the notes that its formulas use. Null leaves a name as it is. */
export function changeNotes(text: string, to: (name: string) => string | null): string {
  // Most notes have none.
  if (!text.includes("|") || !text.includes("!")) return text;
  return changeCells(text, (cell) =>
    isFormula(cell.trimStart())
      ? cell.replace(NOTE_IN, (all, inBrackets?: string, word?: string) => {
          const name = (inBrackets ?? word)?.trim();
          const next = name ? to(name) : null;
          return next !== null && isNoteWord(next) ? `[${next}].` : all;
        })
      : cell,
  );
}

/** The names of the notes that the formulas of a text use, as they are written. */
export function notesIn(text: string): string[] {
  const names = new Set<string>();
  changeNotes(text, (name) => (names.add(name), null));
  return [...names];
}
