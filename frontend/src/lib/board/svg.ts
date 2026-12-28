import { exportToSvg, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { BoardFile } from "./file";

/** A whiteboard as one picture; null when nothing is on it. */
export async function boardToSvg(board: BoardFile): Promise<Blob | null> {
  const elements = restoreElements(board.elements as unknown as ExcalidrawElement[], null).filter((e) => !e.isDeleted) as NonDeletedExcalidrawElement[];
  if (!elements.length) return null;
  const svg = await exportToSvg({
    elements,
    files: board.files as BinaryFiles,
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
    exportPadding: 24,
  });
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
