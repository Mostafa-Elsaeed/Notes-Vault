// Whiteboards, and PDFs with what is written on them, as PDF files.

import { Download, FileDown } from "@/components/ui/appIcons";
import { isBoard, parseBoard } from "@/lib/board/file";
import { serveFonts } from "@/lib/board/load";
import { isOn, type useFeatures } from "@/lib/features";
import { inkPath } from "@/lib/pdf/files";
import { parseInk } from "@/lib/pdf/ink";
import { parentOf, stem } from "@/lib/vault/paths";
import { saveToDevice } from "@/lib/vault/VaultStore";
import type { Workspace } from "./WorkspaceContext";

interface Options extends Pick<Workspace, "vault" | "saves" | "notice" | "askText"> {
  features: ReturnType<typeof useFeatures>;
}

export function pdfActions({ vault, saves, notice, askText, features }: Options): Pick<Workspace, "pdfItems"> {
  const pdfItems: Workspace["pdfItems"] = (path, getBoard) => {
    if (!isOn("pdfExport", features)) return [];
    const make = async (): Promise<File | null> => {
      let bytes: Uint8Array | null;
      let name = stem(path);
      if (isBoard(path)) {
        if (!getBoard) await saves.flush(path);
        const board = getBoard?.() ?? parseBoard(await vault.read(path));
        serveFonts();
        const { boardToPdf } = await import("@/lib/board/pdf");
        bytes = await boardToPdf(board, name);
        if (!bytes) notice("There is nothing on this board yet.");
      } else {
        const ink = inkPath(path);
        await saves.flush(ink);
        const strokes = vault.exists(ink) ? parseInk(await vault.read(ink)) : [];
        const { withInk } = await import("@/lib/pdf/export");
        bytes = await withInk(await vault.readBytes(path), strokes, (again) => askText(again ? "Wrong password. Try again" : "Password of this PDF"));
        name += " with handwriting";
      }
      return bytes && new File([bytes.slice()], `${name}.pdf`, { type: "application/pdf" });
    };
    const run = async (then: (file: File) => unknown) => {
      try {
        notice("Making the PDF…");
        const file = await make();
        if (file) await then(file);
      } catch (e) {
        notice(`The PDF could not be made: ${(e as Error).message}`);
      }
    };
    const what = isBoard(path) ? "as PDF" : "with handwriting";
    return [
      {
        title: `Download ${what}`,
        icon: <Download size={16} />,
        onClick: () =>
          void run((file) => {
            saveToDevice(file.name, file);
            notice(`Downloaded "${file.name}".`);
          }),
      },
      {
        title: isBoard(path) ? "Save as PDF in the vault" : "Save a copy with handwriting",
        icon: <FileDown size={16} />,
        onClick: () => void run(async (file) => notice(`Saved as "${(await vault.upload(parentOf(path), file)).path}".`)),
      },
    ];
  };
  return { pdfItems };
}
