// Takes back what was just done to some notes: looks at the vault before and after, and brings back the difference.

import { inkPath } from "@/lib/pdf/files";
import { api, type EntryStat } from "@/lib/api";
import { refreshShares } from "@/lib/shares";
import { createStore } from "@/lib/store";
import { LOCK_FILE } from "./crypto";
import { editNote } from "./edit";
import { runLimited } from "./limited";
import { basename, isMarkdown, isSameOrInside, key } from "./paths";
import type { SaveQueue } from "./SaveQueue";
import type { VaultStore } from "./VaultStore";

export interface Undo {
  /** What was done: "Call Omar is done." */
  label: string;
  run: () => Promise<void>;
}
/** Only the last one: those before it can depend on it. */
export const lastUndo = createStore<(Undo & { vault: string }) | null>(null);

interface Where {
  vault: VaultStore;
  saves: SaveQueue;
  renameTo: (from: string, to: string) => Promise<boolean>;
}

/** Requests to the server at the same time. */
const AT_ONCE = 4;

const CHANGED = "It was changed in the meantime, so this cannot be undone. Its older versions are in the version history.";

function textsOf(vault: VaultStore) {
  return new Map(vault.getMarkdownFiles().map(({ path }) => [key(path), { path, text: vault.cachedRead(path) }]));
}

const foldersOf = (vault: VaultStore) => vault.getAllEntries().filter((e) => e.kind === "folder").map((e) => e.path);

/** What is not in the file itself. The file is there already, so a problem here is no reason to say that nothing was undone. */
async function bringBackBelongings(vault: VaultStore, paths: string[]) {
  try {
    for (const path of paths) await api.files.bringBack(vault.id, path);
    if (paths.length) await refreshShares(vault.id);
  } catch (error) {
    console.warn("The versions or the public link did not come back", error);
  }
}

/**
 * Does something with a note, which may also change others, such as the file of its list.
 * @returns What takes it back; null when nothing was changed.
 */
export async function withUndo(where: Where, note: string, work: () => Promise<unknown>): Promise<(() => Promise<void>) | null> {
  const { vault, saves } = where;
  await saves.flush();
  const before = textsOf(vault);
  const foldersBefore = new Set(foldersOf(vault).map(key));
  const moves: { from: string; to: string }[] = [];
  const ref = vault.on("rename", (entry: EntryStat, from: string) => void moves.push({ from, to: entry.path }));
  try {
    await work();
  } finally {
    vault.offref(ref);
  }
  const after = textsOf(vault);
  /** Where something that was at a path is now. */
  const nowAt = (path: string) => moves.reduce((at, m) => (key(at) === key(m.from) ? m.to : at), path);
  const comeFrom = new Set([...before.values()].map(({ path }) => key(nowAt(path))));
  const changed = [...before.values()].flatMap((was) => {
    if (was.text === undefined) return [];
    const now = after.get(key(nowAt(was.path)));
    return now?.text === was.text ? [] : [{ path: was.path, text: was.text, then: now?.text }];
  });
  const made = [...after.values()].filter(({ path }) => !comeFrom.has(key(path)));
  const newFolders = foldersOf(vault).filter((path) => !foldersBefore.has(key(path)) && !moves.some((m) => key(m.to) === key(path)));
  if (!changed.length && !made.length && !moves.length) return null;

  return async () => {
    await saves.flush();
    const main = after.get(key(nowAt(note)));
    if (main ? vault.cachedRead(main.path) !== main.text : vault.exists(note)) throw new Error(CHANGED);
    for (const { from, to } of [...moves].reverse()) if (!(await where.renameTo(to, from))) return;
    for (const { path, text, then } of changed) {
      if (then === undefined) await vault.create(path, text);
      // Others that were changed since keep that.
      else await editNote(vault, saves, path, (now) => (now === text || (now !== then && key(path) !== key(note)) ? null : text));
    }
    await bringBackBelongings(vault, changed.filter((c) => c.then === undefined).map((c) => c.path));
    for (const { path, text } of made) if (vault.cachedRead(path) === text) await vault.delete(path);
    // The inner ones first. One with something else in it stays.
    for (const path of newFolders.sort((a, b) => b.length - a.length)) {
      if (vault.exists(path) && !vault.getAllEntries().some((e) => key(e.path) !== key(path) && isSameOrInside(e.path, path))) await vault.delete(path);
    }
  };
}

/** What is read before deleting it stays in memory, and comes over the network. */
const MOST_BYTES = 50 * 1024 * 1024;

/** The files and folders at some paths, with what is in them and the handwriting that belongs to them. */
function allIn(vault: VaultStore, paths: string[]): EntryStat[] {
  const roots = paths.flatMap((p) => [p, inkPath(p)]);
  return vault.getAllEntries().filter((e) => roots.some((root) => isSameOrInside(e.path, root)));
}

/** Not a folder with a lock, whose key would be needed to write its files again, and nothing that is too large to keep. */
export function canUndoDeleting(vault: VaultStore, paths: string[]): boolean {
  const all = allIn(vault, paths);
  return !all.some((e) => vault.isClosed(e.path) || basename(e.path) === LOCK_FILE) && all.reduce((sum, e) => sum + e.size, 0) <= MOST_BYTES;
}

/** Deletes files and folders. @returns What brings them back; null when they were not deleted. */
export async function deleteWithUndo({ vault, saves }: Pick<Where, "vault" | "saves">, paths: string[], remove: () => Promise<boolean>): Promise<(() => Promise<void>) | null> {
  await saves.flush();
  const all = allIn(vault, paths);
  const folders = all.filter((e) => e.kind === "folder").map((e) => e.path);
  const kept = new Map<string, { text: string } | { bytes: ArrayBuffer }>();
  const files = all.filter((e) => e.kind !== "folder");
  await runLimited(files, AT_ONCE, async ({ path, binary }) => {
    kept.set(path, isMarkdown(path) || !binary ? { text: await vault.read(path) } : { bytes: (await vault.readBytes(path)).slice().buffer });
  });
  const unread = files.find((e) => !kept.has(e.path));
  if (unread) throw new Error(`"${basename(unread.path)}" could not be read, so nothing was deleted. Try again.`);
  if (!(await remove())) return null;
  return async () => {
    if (paths.some((path) => vault.exists(path))) throw new Error("There is something else with this name now, so this cannot be undone.");
    // The outer ones first.
    for (const folder of folders.sort((a, b) => a.length - b.length)) if (!vault.exists(folder)) await vault.createFolder(folder);
    const missing = new Set(kept.keys());
    await runLimited([...kept], AT_ONCE, async ([path, file]) => {
      await ("text" in file ? vault.create(path, file.text) : vault.writeBytes(path, file.bytes));
      missing.delete(path);
    });
    // The server knows what belongs to the files of a folder.
    await bringBackBelongings(vault, [...paths, ...paths.map(inkPath)].filter((path) => vault.exists(path)));
    if (missing.size) throw new Error(`Not everything came back: ${[...missing].slice(0, 6).map((path) => `"${basename(path)}"`).join(", ")}${missing.size > 6 ? ` and ${missing.size - 6} more` : ""}.`);
  };
}

/** Says what was done, with a button that takes it back. */
export function offerUndo({ vault, notice }: { vault: VaultStore; notice: (message: string, action?: { label: string; run: () => void }) => void }, label: string, back: (() => Promise<void>) | null) {
  if (!back) return;
  const undo = {
    label,
    vault: vault.id,
    run: async () => {
      // Once is enough, also when the button is pressed again.
      if (lastUndo.get() === undo) lastUndo.set(null);
      try {
        await back();
        notice("Undone.");
      } catch (error) {
        notice((error as Error).message);
      }
    },
  };
  lastUndo.set(undo);
  notice(label, { label: "Undo", run: () => void undo.run() });
}
