// Moving and deleting files and folders, one or several together.

import { basename, isSameOrInside, join, key, parentOf } from "@/lib/vault/paths";
import { outermost } from "@/lib/vault/selection";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import { canUndoDeleting, deleteWithUndo, offerUndo } from "@/lib/vault/undo";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { Workspace } from "./WorkspaceContext";

interface Options extends Pick<Workspace, "notice" | "askConfirm" | "renameTo"> {
  vault: VaultStore;
  saves: SaveQueue;
  /** Asks for one of some values; null when nothing was chosen. */
  askChoice: (title: string, value: string, options: { value: string; label: string }[], confirmText: string) => Promise<string | null>;
}

/** More names than this do not help. */
const NAMES = 6;

export function entryActions({ vault, saves, notice, askConfirm, renameTo, askChoice }: Options): Pick<Workspace, "deleteEntries" | "moveEntries" | "moveInto"> {
  const existing = (paths: string[]) => outermost(paths).flatMap((p) => vault.getEntry(p) ?? []);
  const quoted = (path: string) => `"${basename(path)}"`;

  const moveInto = async (paths: string[], folder: string) => {
    const moving = existing(paths).filter((e) => !isSameOrInside(folder, e.path) && key(parentOf(e.path)) !== key(folder));
    const taken: string[] = [];
    let moved = 0;
    for (const { path } of moving) {
      const target = join(folder, basename(path));
      if (vault.exists(target)) taken.push(path);
      // It has said why. The next one would most likely fail for the same reason.
      else if (!(await renameTo(path, target))) break;
      else moved++;
    }
    if (taken.length) notice(`Not moved, because the folder has something with the same name: ${taken.map(quoted).join(", ")}`);
    if (moving.length > 1 && moved < moving.length) notice(`${moved} of ${moving.length} were moved.`);
    return moved === moving.length;
  };

  const removeAll = async (paths: string[]) => {
    let deleted = 0;
    try {
      for (const path of paths) {
        await vault.delete(path);
        deleted++;
      }
      return true;
    } catch (error) {
      notice((error as Error).message);
      if (paths.length > 1) notice(`${deleted} of ${paths.length} were deleted.`);
      return false;
    }
  };

  return {
    moveInto,
    moveEntries: async (paths) => {
      const entries = existing(paths);
      if (!entries.length) return false;
      const folders = vault
        .getVisibleEntries()
        .filter((e) => e.kind === "folder" && !entries.some((from) => isSameOrInside(e.path, from.path)) && !vault.isClosed(e.path))
        .map((e) => e.path)
        .sort((a, b) => a.localeCompare(b));
      const options = [{ value: "", label: "Top of the vault" }, ...folders.map((f) => ({ value: f, label: f }))];
      const title = entries.length === 1 ? `Move ${quoted(entries[0].path)} to` : `Move ${entries.length} items to`;
      const folder = await askChoice(title, parentOf(entries[0].path), options, "Move");
      return folder !== null && moveInto(paths, folder);
    },
    deleteEntries: async (paths, isSure) => {
      const entries = existing(paths);
      if (!entries.length) return false;
      const named = entries.map((e) => (e.kind === "folder" ? `the folder ${quoted(e.path)} and everything in it` : quoted(e.path)));
      const what = named.length <= NAMES ? named.join(", ") : `${named.slice(0, NAMES).join(", ")} and ${named.length - NAMES} more`;
      const all = entries.map((e) => e.path);
      const canUndo = canUndoDeleting(vault, all);
      const title = entries.length === 1 ? `Delete ${entries[0].kind === "folder" ? "folder" : "file"}` : `Delete ${entries.length} items`;
      if (!isSure && !(await askConfirm(title, `Are you sure you want to delete ${what}? ${canUndo ? "Undo is offered right after it." : "This cannot be undone."}`))) return false;
      if (!canUndo) return removeAll(all);
      try {
        const back = await deleteWithUndo({ vault, saves }, all, () => removeAll(all));
        offerUndo({ vault, notice }, entries.length === 1 ? `${quoted(all[0])} was deleted.` : `${entries.length} items were deleted.`, back);
        return back !== null;
      } catch (error) {
        notice((error as Error).message);
        return false;
      }
    },
  };
}
