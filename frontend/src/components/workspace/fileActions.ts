// Making, naming, copying and locking files and folders. Moving and deleting them is in entryActions.ts.

import { BOARD_EXTENSION, isBoard, writeBoard } from "@/lib/board/file";
import { isPdf, isSource, parsePlace } from "@/lib/cite/place";
import { followRename } from "@/lib/ownFolders";
import { inkPath } from "@/lib/pdf/files";
import { getSettings } from "@/lib/settings";
import { listOfNote } from "@/lib/tasks/lists";
import { mapLeaves } from "@/lib/tiles";
import { renameWithLinks } from "@/lib/vault/followLinks";
import { parseLinktext } from "@/lib/vault/metadata";
import { basename, extension, isMarkdown, join, parentOf, stem, validateName } from "@/lib/vault/paths";
import { safeType, saveToDevice } from "@/lib/vault/VaultStore";
import type { ActionCore } from "./actionCore";
import type { Workspace } from "./WorkspaceContext";

interface Options extends ActionCore, Pick<Workspace, "askText" | "openFile" | "openBeside"> {
  activePath: () => string | null;
}

export function fileActions({ vault, saves, notice, report, setLayout, layoutNow, askText, openFile, openBeside, activePath }: Options) {
  const createNote = async (folder: string, name?: string, open: { newLeaf?: boolean } = {}) => {
    const path = name ? join(folder, `${name}.md`) : vault.getAvailablePath(folder, "Untitled", "md");
    try {
      await vault.create(path, "");
      openFile(path, open);
      return path;
    } catch (error) {
      report(error);
    }
  };

  const createBoard = async (folder: string) => {
    const path = vault.getAvailablePath(folder, "Whiteboard", BOARD_EXTENSION);
    try {
      await vault.create(path, writeBoard({ elements: [], appState: {}, files: {}, paper: getSettings().board.paper }));
      openFile(path);
    } catch (error) {
      report(error);
    }
  };

  const renameTo = async (from: string, to: string) => {
    if (from === to) return true;
    try {
      await saves.flush();
      const links = await renameWithLinks(vault, saves, from, to, (path) => listOfNote(vault, path) !== null);
      await followRename(vault, from, to);
      const remap = (p: string | null) =>
        p && (p.toLowerCase() === from.toLowerCase() || p.toLowerCase().startsWith(from.toLowerCase() + "/"))
          ? to + p.slice(from.length)
          : p;
      setLayout((l) => mapLeaves(l, (leaf) => ({ ...leaf, path: remap(leaf.path), history: leaf.history.map(remap) })));
      if (links.changed) notice(`Links in ${links.changed} ${links.changed === 1 ? "note" : "notes"} follow the new name.`);
      if (links.failed.length) notice(`The links in these notes could not be changed: ${links.failed.map(stem).join(", ")}`);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  };

  const lockFolder = async (folder: string) => {
    const inFolder = async () => {
      await saves.flush();
      return !saves.hasFailed(folder);
    };
    // Tried first while everything is still open, so nothing typed is lost when it does not work.
    if (!(await inFolder()) || !(await vault.lock(folder, inFolder))) {
      notice(`"${basename(folder)}" stays open: its last changes could not be saved.`);
    }
  };

  return {
    renameTo,
    lockFolder,
    openLink: async (linktext, sourcePath, inNewLeaf) => {
      const { path } = parseLinktext(linktext);
      const dest = vault.getFirstLinkpathDest(path, sourcePath);
      const place = parsePlace(parseLinktext(linktext).subpath);
      if (dest && place && isSource(dest.path)) return openBeside(dest.path, layoutNow().activeId, { place });
      if (dest) return openFile(dest.path, { newLeaf: inNewLeaf });
      if (!path) return;
      // Clicking an unresolved link creates the note, like Obsidian.
      const target = extension(path) ? path : `${path}.md`;
      const problem = target.split("/").map(validateName).find(Boolean);
      if (problem) return notice(problem);
      try {
        await vault.create(target, "");
        openFile(target, { newLeaf: inNewLeaf });
      } catch (error) {
        report(error);
      }
    },
    newNote: async (folder, options) => {
      await createNote(folder ?? parentOf(activePath() ?? ""), undefined, options);
    },
    newBoard: (folder) => createBoard(folder ?? parentOf(activePath() ?? "")),
    newFolder: async (folder = "") => {
      const name = await askText("New folder name", "Untitled");
      if (!name) return;
      const problem = validateName(name);
      if (problem) return notice(problem);
      try {
        await vault.createFolder(join(folder, name));
      } catch (error) {
        report(error);
      }
    },
    renameEntry: async (path) => {
      const entry = vault.getEntry(path);
      if (!entry) return;
      const md = entry.kind === "file" && (isMarkdown(path) || isBoard(path));
      const current = md ? stem(path) : basename(path);
      const name = await askText(entry.kind === "folder" ? "Rename folder" : "Rename file", current);
      if (!name || name === current) return;
      const problem = validateName(name);
      if (problem) return notice(problem);
      await renameTo(path, join(parentOf(path), md ? `${name}.${extension(path)}` : name));
    },
    copyEntry: async (path) => {
      try {
        await Promise.all([saves.flush(path), saves.flush(inkPath(path))]);
        const copy = vault.getAvailablePath(parentOf(path), `${stem(path)} copy`, extension(path));
        if (vault.getEntry(path)?.binary) await vault.writeBytes(copy, (await vault.readBytes(path)).slice().buffer);
        else await vault.create(copy, await vault.read(path));
        const ink = inkPath(path);
        if (isPdf(path) && vault.exists(ink)) await vault.create(inkPath(copy), await vault.read(ink));
      } catch (error) {
        report(error);
      }
    },
    download: async (path) => {
      try {
        await saves.flush(path);
        saveToDevice(basename(path), new Blob([(await vault.readBytes(path)).slice()], { type: safeType(path) }));
      } catch (error) {
        report(error);
      }
    },
  } satisfies Partial<Workspace>;
}
