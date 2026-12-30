// Links from a whiteboard to files of the vault: a card has one of its own, and a typed text can have [[links]] like a note.

import { changeLinks } from "@/lib/vault/changeLinks";
import { parseLinktext, parseMetadata } from "@/lib/vault/metadata";
import { type BoardElement, parseBoard, writeBoard } from "./file";

/** What is read of an Excalidraw element here. */
export interface BoardThing extends BoardElement {
  type?: string;
  x?: number;
  y?: number;
  text?: string;
  originalText?: string;
  link?: string | null;
  /** The card or arrow that a text is in. */
  containerId?: string | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
}

export const linkTo = (name: string) => `[[${name}]]`;

/** What a link of a card leads to in the vault; null for a web address. */
export const targetOf = (link: string | null | undefined) => /^\[\[([^\]]+)\]\]$/.exec(link ?? "")?.[1] ?? null;

/** The text as it was typed, without the line breaks that only fit it into its box. */
export const typedIn = (element: BoardThing) => element.originalText ?? element.text ?? "";

/** Markdown as text for a card, which shows no bold letters or headings. Its links stay. */
export const plainText = (markdown: string) =>
  markdown
    .replace(/^#{1,6} +/gm, "")
    .replace(/^(\s*)[-*+] +/gm, "$1• ")
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "$1")
    .trim();

/** The names of all files that an element links to, as they are written. */
export function namesIn(element: BoardThing): string[] {
  const own = targetOf(element.link);
  const { links, embeds } = parseMetadata(typedIn(element));
  return [...(own ? [parseLinktext(own).path] : []), ...[...links, ...embeds].map((l) => parseLinktext(l.link).path)].filter(Boolean);
}

const lastPart = (link: string | null | undefined) => parseLinktext(targetOf(link) ?? "").path.split("/").pop()!;

/** The same board with other targets for its links. Null when nothing changes. @param to Null leaves a link as it is. */
export function changeBoardLinks(text: string, to: (path: string) => string | null): string | null {
  const board = parseBoard(text);
  let changed = false;
  /** Cards that show the name of their file, and its new one. */
  const titles = new Map<string, { old: string; now: string }>();
  for (const { id, link } of board.elements as BoardThing[]) if (targetOf(link)) titles.set(id, { old: lastPart(link), now: lastPart(changeLinks(link!, to)) });

  const elements = board.elements.map((element: BoardThing) => {
    const next = { ...element };
    const title = titles.get(element.containerId ?? "");
    // Not a text of the user's own.
    if (title && typedIn(element) === title.old && title.now !== title.old) Object.assign(next, { text: title.now, originalText: title.now });
    if (targetOf(element.link)) next.link = changeLinks(element.link!, to);
    if (next.text) next.text = changeLinks(next.text, to);
    if (next.originalText) next.originalText = changeLinks(next.originalText, to);
    if (next.link === element.link && next.text === element.text && next.originalText === element.originalText) return element;
    changed = true;
    // Newer than the one that is on the screen somewhere: see mergeBoards.
    return { ...next, version: element.version + 1, versionNonce: element.versionNonce + 1 };
  });
  return changed ? writeBoard({ ...board, elements }) : null;
}
