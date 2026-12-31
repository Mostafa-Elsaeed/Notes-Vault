// Links to a note, and formulas about its tables, go along when it gets another name or place.

import { isBoard, parseBoard } from "@/lib/board/file";
import { changeBoardLinks, namesIn } from "@/lib/board/links";
import { changeNotes, notesIn } from "@/lib/otherNotes";
import type { SaveQueue } from "./SaveQueue";
import { changeLinks, pathIn } from "./changeLinks";
import { editNote } from "./edit";
import { runLimited } from "./limited";
import type { LinkCache } from "./metadata";
import { isMarkdown, isSameOrInside, key } from "./paths";
import type { VaultStore } from "./VaultStore";

const linksOf = (vault: VaultStore, path: string): LinkCache[] => {
  const found = vault.getFileCache(path);
  return [...(found?.links ?? []), ...(found?.embeds ?? [])];
};
/** A box with a link: the line that shows a task which is a note. */
const TASK_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[.\]\s+\[\[/;

interface Linking {
  path: string;
  /** What is written, and the file it leads to. */
  targets: Map<string, string | undefined>;
  /** Those that lead to a task. */
  tasks: Set<string>;
}

/** The names that each whiteboard links to, for the version it had when it was read. */
const read = new WeakMap<VaultStore, Map<string, { version: number; names: string[] }>>();

/** The whiteboards with a card or a text that links to a file. They are not kept in memory like notes, so they are read here, each version once. */
export async function boardsAbout(vault: VaultStore, target: string): Promise<string[]> {
  const known = read.get(vault) ?? new Map<string, { version: number; names: string[] }>();
  read.set(vault, known);
  const boards = vault.getFiles().filter(({ path }) => isBoard(path) && !vault.isClosed(path));
  await runLimited(boards, 3, async ({ path, version }) => {
    if (known.get(path)?.version === version) return;
    // A damaged board, or no connection: it is not shown then.
    const names = await vault.read(path).then((text) => parseBoard(text).elements.flatMap(namesIn), () => null);
    if (names) known.set(path, { version, names });
  });
  const leadsThere = (path: string) => known.get(path)?.names.some((name) => key(vault.getFirstLinkpathDest(name, path)?.path ?? "") === key(target));
  return boards.map((b) => b.path).filter(leadsThere);
}

/** The same for all files, before one is renamed. */
async function boardsWithLinks(vault: VaultStore, saves: SaveQueue): Promise<Linking[]> {
  const found: Linking[] = [];
  for (const { path } of vault.getFiles(true)) {
    if (!isBoard(path) || vault.isClosed(path)) continue;
    try {
      await saves.flush(path);
      const names = parseBoard(await vault.read(path)).elements.flatMap(namesIn);
      if (names.length) found.push({ path, targets: new Map(names.map((name) => [name, vault.getFirstLinkpathDest(name, path)?.path])), tasks: new Set() });
    } catch {
      // A damaged board, or no connection: the rename itself says so.
    }
  }
  return found;
}

/**
 * Renames a file or folder, and changes the links that would lead to nothing, or to another file, afterwards.
 * @param isTask Whether a file is a task. The lines that show those are written together with the tasks: see tasks/listFile.ts.
 * @returns How many notes were changed, and those that could not be.
 */
export async function renameWithLinks(vault: VaultStore, saves: SaveQueue, from: string, to: string, isTask: (path: string) => boolean = () => false): Promise<{ changed: number; failed: string[] }> {
  const moved = (path: string) => (isSameOrInside(path, from) ? to + path.slice(from.length) : path);
  const before: Linking[] = vault.getMarkdownFiles().flatMap(({ path }) => {
    const written = [...linksOf(vault, path).map(pathIn), ...notesIn(vault.cachedRead(path) ?? "")].filter(Boolean);
    const targets = new Map(written.map((name) => [name, vault.getFirstLinkpathDest(name, path)?.path] as const));
    const tasks = new Set([...targets].flatMap(([written, target]) => (target && isTask(target) ? [written] : [])));
    return targets.size ? [{ path, targets, tasks }] : [];
  });
  const boards = await boardsWithLinks(vault, saves);
  await vault.rename(from, to);

  let changed = 0;
  const failed: string[] = [];
  for (const { path, targets, tasks } of [...before, ...boards]) {
    const source = moved(path);
    const wanted = new Map<string, string>();
    for (const [written, target] of targets) {
      if (!target) continue;
      const now = moved(target);
      const found = vault.getFirstLinkpathDest(written, source)?.path;
      if (found && key(found) === key(now)) continue;
      const text = vault.linkText(now, source);
      wanted.set(written, isMarkdown(now) && /\.md$/i.test(written) ? `${text}.md` : text);
    }
    if (!wanted.size) continue;
    try {
      if (await editNote(vault, saves, source, (text) => {
        if (isBoard(source)) return changeBoardLinks(text, (written) => wanted.get(written) ?? null);
        const links = changeLinks(text, (written, line) => (tasks.has(written) && TASK_LINE.test(line) ? null : (wanted.get(written) ?? null)));
        const next = changeNotes(links, (written) => wanted.get(written) ?? null);
        return next === text ? null : next;
      })) changed++;
    } catch {
      // The others still get theirs.
      failed.push(source);
    }
  }
  return { changed, failed };
}
