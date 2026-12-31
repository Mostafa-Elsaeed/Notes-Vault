// Takes back what was just done to some notes: looks at the vault before and after, and brings back the difference.

import { inkPath } from "@/lib/pdf/files";
import { api, type EntryStat } from "@/lib/api";
import { refreshShares } from "@/lib/shares";
import { createStore } from "@/lib/store";
import { editNote } from "./edit";
import { isMarkdown, isSameOrInside, key } from "./paths";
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

/** Deletes a file. @returns What brings it back. */
export async function deleteWithUndo({ vault, saves }: Pick<Where, "vault" | "saves">, path: string, remove: () => Promise<boolean>): Promise<(() => Promise<void>) | null> {
  await saves.flush(path);
  const files = [path, inkPath(path)].filter((p) => vault.exists(p));
  const kept = await Promise.all(files.map(async (p) => (isMarkdown(p) || !vault.getEntry(p)!.binary ? { path: p, text: await vault.read(p) } : { path: p, bytes: (await vault.readBytes(p)).slice().buffer })));
  if (!(await remove())) return null;
  return async () => {
    if (vault.exists(path)) throw new Error("There is another file with this name now, so this cannot be undone.");
    for (const file of kept) await ("text" in file ? vault.create(file.path, file.text) : vault.writeBytes(file.path, file.bytes));
    await bringBackBelongings(vault, files);
  };
}
