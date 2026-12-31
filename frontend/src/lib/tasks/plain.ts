// For who turned the symbols off: what is typed is only the name, and what the buttons choose is kept beside it, in symbols that nobody sees.

import type { Quick } from "./quick";

/** The kinds that stay in the text. A tag is a word of any note, not a symbol of the tasks. */
export const isInText = (kind: Quick["marks"][number]["kind"]) => kind === "tag";

type Read = (text: string) => Quick;

/** @param chosen What the buttons wrote. */
export function readPlain(text: string, chosen: string, read: Read): Quick {
  const quick = read(chosen);
  const tags = read(text).marks.filter((m) => isInText(m.kind));
  return { ...quick, title: text.replace(/\s+/g, " ").trim(), marks: [...quick.marks, ...tags] };
}

/** An idea such as "Read 20 pages *daily", as its name and what is chosen with it. */
export function splitChosen(text: string, read: Read): { text: string; chosen: string } {
  const { title, marks } = read(text);
  const chosen = marks.filter((m) => !isInText(m.kind)).map((m) => text.slice(m.from, m.to).trim());
  return { text: title, chosen: chosen.join(" ") };
}
