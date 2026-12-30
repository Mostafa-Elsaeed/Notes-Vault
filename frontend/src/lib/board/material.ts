// What an AI gets to see of a whiteboard, or of the part that is selected on it.

import { type BoardThing, namesIn, typedIn } from "./links";

export interface Material<E extends BoardThing = BoardThing> {
  /** The things themselves, for a picture of them. */
  elements: E[];
  /** What is typed on them, from top to bottom, and the arrows between cards. */
  text: string;
  /** Whether there is more to see than the text says: handwriting, drawings, pictures. */
  needsPicture: boolean;
  /** The files that they lead to. */
  files: string[];
  /** Files that must not be read, with the things that lead to them left out. */
  locked: string[];
}

const BOXES = new Set(["rectangle", "ellipse", "diamond", "frame"]);
/** Things whose tops are this close are in one row, read from left to right. */
const ROW = 40;

/**
 * @param all Everything on the board
 * @param selected The ids of what is chosen; nothing means all of it.
 * @param find The file that a link leads to
 */
export function materialOf<E extends BoardThing>(all: readonly E[], selected: ReadonlySet<string>, find: (name: string) => string | null, isLocked: (path: string) => boolean): Material<E> {
  const shown = all.filter((e) => !e.isDeleted);
  // The text in a card goes with it.
  const chosen = selected.size ? shown.filter((e) => selected.has(e.id) || (e.containerId && selected.has(e.containerId))) : shown;

  const files = new Set<string>();
  const locked = new Set<string>();
  const closed = new Set<string>();
  for (const element of chosen) {
    const paths = namesIn(element).flatMap((name) => find(name) ?? []);
    for (const path of paths) (isLocked(path) ? locked : files).add(path);
    // The name alone can say too much.
    if (paths.some(isLocked)) closed.add(element.id).add(element.containerId ?? element.id);
  }
  const elements = chosen.filter((e) => !closed.has(e.id) && !(e.containerId && closed.has(e.containerId)));

  const texts = new Map<string, string>();
  for (const e of elements) if (e.type === "text" && typedIn(e).trim()) texts.set(e.containerId ?? e.id, typedIn(e).trim());
  const byId = new Map(elements.map((e) => [e.id, e]));
  const isArrow = (id: string) => byId.get(id)?.type === "arrow";
  const place = (id: string) => byId.get(id) ?? elements.find((e) => e.containerId === id);
  const rows = [...texts.keys()].filter((id) => !isArrow(id)).sort((a, b) => {
    const [one, two] = [place(a), place(b)];
    return Math.round((one?.y ?? 0) / ROW) - Math.round((two?.y ?? 0) / ROW) || (one?.x ?? 0) - (two?.x ?? 0);
  });

  const between = new Set<string>();
  const arrows = elements.flatMap((e) => {
    const [from, to] = [e.startBinding, e.endBinding].map((end) => end && texts.get(end.elementId));
    if (e.type !== "arrow" || !from || !to) return [];
    between.add(e.id);
    const label = texts.get(e.id);
    return [`${oneLine(from)} -> ${oneLine(to)}${label ? ` (${oneLine(label)})` : ""}`];
  });

  return {
    elements,
    text: [...rows.map((id) => texts.get(id)!), ...(arrows.length ? [arrows.join("\n")] : [])].join("\n\n"),
    needsPicture: elements.some((e) => e.type !== "text" && !(BOXES.has(e.type ?? "") && texts.has(e.id)) && !between.has(e.id)),
    files: [...files],
    locked: [...locked],
  };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").slice(0, 120);

export const CUT = "[…]";

/** Shortens texts so that all of them fit. Short ones stay whole; the long ones share what is left. */
export function shareRoom(texts: string[], room: number): string[] {
  const order = texts.map((text, i) => ({ i, length: text.length })).sort((a, b) => a.length - b.length);
  const result = [...texts];
  let left = room;
  order.forEach(({ i, length }, done) => {
    const share = Math.floor(left / (order.length - done));
    if (length > share) result[i] = `${texts[i].slice(0, Math.max(0, share))}\n${CUT}`;
    left -= Math.min(length, share);
  });
  return result;
}
