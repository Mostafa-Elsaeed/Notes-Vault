import { exportToBlob } from "@excalidraw/excalidraw";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { toBase64 } from "@/lib/vault/crypto";

/** The largest that the server passes on */
const MOST_BYTES = 4 * 1024 * 1024;

/** A part of a whiteboard for the AI, as a PNG in base64: as large as it is of use, and smaller when photos make it too heavy. */
export async function pictureForAi(elements: readonly NonDeletedExcalidrawElement[], files: BinaryFiles): Promise<string> {
  for (const longest of [2000, 1400, 900, 600]) {
    const bytes = new Uint8Array(await (await boardPicture(elements, files, longest)).arrayBuffer());
    if (bytes.length > MOST_BYTES) continue;
    return toBase64(bytes);
  }
  throw new Error("The pictures on this part of the board are too large.");
}

/** A part of a whiteboard as a PNG on white. @param longest Pixels of its longer side, at most */
export const boardPicture = (elements: readonly NonDeletedExcalidrawElement[], files: BinaryFiles, longest: number) =>
  exportToBlob({
    elements,
    files,
    mimeType: "image/png",
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
    exportPadding: 24,
    // Sharp, but never too large for a tablet to handle.
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(2, longest / Math.max(width, height));
      return { width: width * scale, height: height * scale, scale };
    },
  });
