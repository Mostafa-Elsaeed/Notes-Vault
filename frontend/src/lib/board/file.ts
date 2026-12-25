import { extension } from "@/lib/vault/paths";

export const BOARD_EXTENSION = "excalidraw";
export const isBoard = (path: string) => extension(path) === BOARD_EXTENSION;

/** What is printed on the page behind the ink. */
export type Paper = "blank" | "ruled" | "grid" | "dots";
/** Distance between its lines. */
export const PAPER_LINE = 32;
export const PAPERS: Paper[] = ["blank", "ruled", "grid", "dots"];

export interface BoardElement {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  index?: string | null;
  fileId?: string | null;
}

/** An Excalidraw file; `notesVault` is ours, other programs skip it. */
export interface BoardFile<E extends BoardElement = BoardElement> {
  elements: E[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
  paper: Paper;
}

const KEPT_STATE = ["gridSize", "gridStep", "gridModeEnabled", "viewBackgroundColor"];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads a board. An empty file is a new board; throws when the text is something else. */
export function parseBoard(text: string): BoardFile {
  if (!text.trim()) return { elements: [], appState: {}, files: {}, paper: "ruled" };
  const data: unknown = JSON.parse(text);
  if (!isObject(data) || !Array.isArray(data.elements)) throw new Error("This is not a whiteboard file.");
  const paper = isObject(data.notesVault) ? (data.notesVault.paper as Paper) : "blank";
  return {
    elements: data.elements.filter((e) => isObject(e) && typeof e.id === "string") as unknown as BoardElement[],
    appState: isObject(data.appState) ? data.appState : {},
    files: isObject(data.files) ? data.files : {},
    paper: PAPERS.includes(paper) ? paper : "blank",
  };
}

/** One element per line: small, and Git shows what changed. */
export function writeBoard({ elements, appState, files, paper }: { elements: readonly BoardElement[]; appState: object; files: object; paper: Paper }) {
  const shown = elements.filter((e) => !e.isDeleted);
  const used = new Set(shown.map((e) => e.fileId).filter(Boolean));
  const state = Object.fromEntries(Object.entries(appState).filter(([k]) => KEPT_STATE.includes(k)));
  const images = Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id)));
  return `{
"type": "excalidraw",
"version": 2,
"source": "Notes Vault",
"notesVault": ${JSON.stringify({ paper })},
"elements": [
${shown.map((e) => JSON.stringify(e)).join(",\n")}
],
"appState": ${JSON.stringify(state)},
"files": ${JSON.stringify(images)}
}
`;
}

const stamp = (e: BoardElement | undefined) => (e ? `${e.version}:${e.versionNonce}` : "");

/**
 * Brings together what two devices made of the same board. Whatever only one of them added, changed or removed is taken
 * over; when both changed the same element, the one changed more often wins, and a change wins over a removal.
 */
export function mergeBoards<T extends BoardFile>(base: BoardFile, mine: T, theirs: BoardFile): T {
  const before = new Map(base.elements.map((e) => [e.id, e]));
  const here = new Map(mine.elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const there = new Map(theirs.elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));

  const elements: BoardElement[] = [];
  for (const id of new Set([...there.keys(), ...here.keys()])) {
    const old = before.get(id);
    const a = here.get(id);
    const b = there.get(id);
    if (a && b) {
      const mineWins = a.version !== b.version ? a.version > b.version : a.versionNonce <= b.versionNonce;
      elements.push(mineWins ? a : b);
    } else {
      const only = (a ?? b)!;
      if (stamp(old) !== stamp(only)) elements.push(only);
    }
  }
  // Both devices give each element its place in the stack as a sortable text.
  if (elements.every((e) => e.index)) elements.sort((a, b) => (a.index! < b.index! ? -1 : a.index! > b.index! ? 1 : a.id < b.id ? -1 : 1));

  const appState = { ...theirs.appState };
  for (const [k, value] of Object.entries(mine.appState)) if (JSON.stringify(value) !== JSON.stringify(base.appState[k])) appState[k] = value;
  return {
    ...mine,
    elements,
    appState,
    files: { ...theirs.files, ...mine.files },
    paper: mine.paper !== base.paper ? mine.paper : theirs.paper,
  };
}

/** Whether two boards show the same elements in the same state. */
export function sameElements(a: readonly BoardElement[], b: readonly BoardElement[]) {
  const list = (elements: readonly BoardElement[]) => elements.filter((e) => !e.isDeleted).map((e) => `${e.id}:${stamp(e)}`).sort().join();
  return list(a) === list(b);
}
