// The block that goes into the note.

import { clean, host } from "./text";
import { formatPlace, type Place } from "./place";

export interface Passage {
  /** The file it is from. */
  path: string;
  text: string;
  place: Place;
  /** Where the page was saved from. */
  url?: string;
}

/** Text from somewhere else, so that it looks in the note as it did there. */
const plain = (line: string) =>
  line
    .replace(/[\\`*[\]<]|==|~~|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, (c) => [...c].map((x) => `\\${x}`).join(""))
    .replace(/(^|[\s(])#(?=\S)/g, "$1\\#")
    .replace(/^([-+]|#+)(?=\s|$)/, "\\$1")
    .replace(/^>/, "\\>")
    .replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");

/** @param target how the note links to the file, without the place */
export function quoteBlock(passage: Passage, target: string, name: string) {
  const { place, url } = passage;
  const paragraphs = clean(passage.text, place.page !== undefined);
  const site = url ? ` ([${host(url)}](${url.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}))` : "";
  const label = name.replace(/[[\]|]/g, " ").trim();
  const source = `— [[${target}${formatPlace(place)}|${label}]]${place.page ? `, p. ${place.page}` : ""}${site}`;
  return [...paragraphs.map(plain), source].map((p) => `> ${p}`).join("\n>\n");
}

/** Where to put a block, and the text to put there. The cursor then goes to the end of it. */
export function placeBlock(note: string, cursor: number, block: string) {
  const head = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(note)?.[0].length ?? 0;
  let at = note.length;
  // A cursor at the very start was never put anywhere.
  if (cursor > head) {
    // Not in the middle of a paragraph: after it.
    const lineStart = note.lastIndexOf("\n", cursor - 1) + 1;
    const lineEnd = note.indexOf("\n", cursor);
    if (note.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim() === "") at = cursor;
    else {
      const gap = /\n[ \t]*(?=\n|$)/.exec(note.slice(cursor));
      at = gap ? cursor + gap.index : note.length;
    }
  }
  const before = note.slice(0, at);
  const breaks = before.trim() === "" ? 0 : Math.max(0, 2 - (/\n*$/.exec(before)?.[0].length ?? 0));
  return { at, insert: `${"\n".repeat(breaks)}${block}\n\n` };
}
