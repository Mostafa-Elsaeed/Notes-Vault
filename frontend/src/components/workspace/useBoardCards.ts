import { CaptureUpdateAction, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { CARD_HEIGHT, CARD_WIDTH, fileCard, type Spot, textCard } from "@/lib/board/cards";
import type { BoardElement } from "@/lib/board/file";
import { type BoardThing, namesIn } from "@/lib/board/links";
import { materialOf } from "@/lib/board/material";
import { canRead, isPdf } from "@/lib/board/readFiles";
import { basename, isMarkdown, stem } from "@/lib/vault/paths";
import type { BoardPart } from "./BoardAi";
import { useWorkspace } from "./WorkspaceContext";

const GAP = 40;

/** The files on a whiteboard: puts them there as cards, and tells what is selected. */
export function useBoardCards(path: string, excalidraw: ExcalidrawImperativeAPI | null) {
  const { vault } = useWorkspace();
  const find = (name: string) => vault.getFirstLinkpathDest(name, path)?.path ?? null;
  const things = () => (excalidraw?.getSceneElements() ?? []) as readonly (BoardElement & ExcalidrawElement)[];
  const chosen = () => {
    const ids = excalidraw?.getAppState().selectedElementIds ?? {};
    return things().filter((e) => ids[e.id]);
  };

  /** Below what is there already, when that is in the way. */
  const freeSpot = (at: Spot, elements: readonly ExcalidrawElement[]): Spot => {
    const spot = { ...at };
    for (let tries = 0; tries < 200; tries++) {
      const inWay = elements.find((e) => {
        const [x1, y1, x2, y2] = getCommonBounds([e]);
        return x1 < spot.x + CARD_WIDTH && x2 > spot.x && y1 < spot.y + CARD_HEIGHT && y2 > spot.y;
      });
      if (!inWay) break;
      spot.y = getCommonBounds([inWay])[3] + GAP / 2;
    }
    return spot;
  };

  const put = (added: readonly ExcalidrawElement[]) =>
    excalidraw?.updateScene({ elements: [...excalidraw.getSceneElementsIncludingDeleted(), ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY });

  /** @param at Where they are dropped; else in the middle of the screen. */
  const addFiles = (paths: string[], at?: { clientX: number; clientY: number }) => {
    if (!excalidraw) return 0;
    const { scrollX, scrollY, zoom, width, height, offsetLeft, offsetTop } = excalidraw.getAppState();
    const start = at
      ? { x: (at.clientX - offsetLeft) / zoom.value - scrollX, y: (at.clientY - offsetTop) / zoom.value - scrollY }
      : { x: width / 2 / zoom.value - scrollX - CARD_WIDTH / 2, y: height / 3 / zoom.value - scrollY };
    const added: ExcalidrawElement[] = [];
    const files = paths.filter((p) => vault.getEntry(p)?.kind === "file" && canRead(p));
    for (const file of files)
      added.push(...fileCard(isMarkdown(file) ? stem(file) : basename(file), vault.linkText(file, path), isPdf(file), freeSpot(start, [...things(), ...added])));
    if (added.length) put(added);
    return files.length;
  };

  /** An answer goes below what it is about. */
  const addText = (text: string) => {
    const about = chosen().length ? chosen() : things();
    const [left, , , bottom] = about.length ? getCommonBounds(about) : [0, 0, 0, 0];
    const card = textCard(text, { x: left, y: bottom + GAP });
    put(card);
    excalidraw?.scrollToContent(card, { fitToViewport: false, animate: true });
  };

  const getPart = (): BoardPart => {
    const selected = new Set(chosen().map((e) => e.id));
    const material = materialOf(things() as readonly BoardThing[], selected, find, (p) => vault.lockOf(p) !== null);
    return { selected: selected.size, material, files: excalidraw?.getFiles() ?? {} };
  };

  /** The file that the selection leads to, when it is one. */
  const chosenFile = () => {
    const files = new Set((chosen() as readonly BoardThing[]).flatMap((e) => namesIn(e).flatMap((name) => find(name) ?? [])));
    return files.size === 1 ? [...files][0] : null;
  };

  return { addFiles, addText, getPart, chosenFile };
}
