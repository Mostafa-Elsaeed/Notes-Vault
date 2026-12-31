// How each kind of file is saved, and what happens when it was changed on another device meanwhile.

import { ApiError } from "@/lib/api";
import { isBoard, mergeBoards, parseBoard, writeBoard } from "@/lib/board/file";
import { mergeTexts } from "@/lib/merge";
import { isInk } from "@/lib/pdf/files";
import { saveInk } from "@/lib/pdf/save";
import { saveNote } from "./live";
import { stem } from "./paths";
import { SaveQueue } from "./SaveQueue";
import type { VaultStore } from "./VaultStore";

export const createSaves = (vault: VaultStore, notice: (message: string) => void) =>
  new SaveQueue(
    async (path, content) => {
      if (isInk(path)) return saveInk(vault, path, content);
      if (!isBoard(path)) return saveNote(vault, path, content, mergeTexts);
      try {
        return await vault.modify(path, content);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 409 && vault.exists(path))) throw error;
        // Two devices wrote on the same whiteboard: keep the lines of both.
        const base = parseBoard(vault.cachedRead(path) ?? "");
        const theirs = parseBoard(await vault.refresh(path));
        return vault.modify(path, writeBoard(mergeBoards(base, parseBoard(content), theirs)));
      }
    },
    (path, error) =>
      notice(
        error instanceof ApiError && error.status === 409
          ? `"${stem(path)}" was changed somewhere else. Reload the page to get the latest version.`
          : `Could not save "${stem(path)}": ${(error as Error).message}`,
      ),
  );
