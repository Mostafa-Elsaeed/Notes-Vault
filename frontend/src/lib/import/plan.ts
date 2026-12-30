// What an import would do, before it does anything: which vaults are in the file, what is new in them, the same, or different.

import type { EntryStat } from "@/lib/api";
import { LOCK_FILE } from "@/lib/vault/crypto";
import { basename, isSameOrInside, join, key, parentOf } from "@/lib/vault/paths";
import type { Zip, ZipItem } from "./zip";

/** In the comment of the zip files that Quanta makes: see VaultExport.cs. Each folder at the top is a vault then. */
export const OWN_ZIP = "Quanta vaults";
/** As on the server. */
export const LARGEST = 50 * 1024 * 1024;

export interface FoundVault {
  name: string;
  files: ZipItem[];
  folders: string[];
}

/** What other programs leave behind. */
const JUNK = /(?:^|\/)(?:__MACOSX|\.git|\.trash)(?:\/|$)|(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$/i;
const PLUGIN = /^\.obsidian\/(?:plugins(?:\/|$)|community-plugins\.json$)/i;
/** Plugins are programs, so they do not come along unless the user wants them. */
export const isPlugin = (path: string) => PLUGIN.test(path);

/** A path that the server takes. Null for one that leads out of the vault. */
function clean(path: string): string | null {
  const parts = path.split("/").filter((p) => p && p !== ".");
  if (!parts.length || parts.includes("..") || path.startsWith("/")) return null;
  return parts.map((p) => p.replace(/[*"\\<>:|?\u0000-\u001f]/g, "-").trim() || "-").join("/");
}

/** @param fileName Names the vault when the notes are not in a folder. */
export function vaultsIn({ items, comment }: Zip, fileName: string): FoundVault[] {
  const all = items.flatMap((item) => {
    const path = JUNK.test(item.path) ? null : clean(item.path);
    return path ? [{ ...item, path }] : [];
  });
  const top = (path: string) => path.split("/")[0];
  const names = [...new Set(all.map((i) => top(i.path)))];
  const hasFiles = all.some((i) => !i.isFolder && !i.path.includes("/"));
  const isInside = (name: string) => all.some((i) => isSameOrInside(i.path, `${name}/.obsidian`));
  // Many folders can also be one vault without a note at the top.
  const isEach = !hasFiles && names.length > 0 && !names.some((n) => key(n) === ".obsidian") && (comment.startsWith(OWN_ZIP) || names.length === 1 || names.some(isInside));
  const vault = (name: string, mine: ZipItem[]): FoundVault => {
    const files = mine.filter((i) => !i.isFolder);
    return { name, files, folders: mine.filter((i) => i.isFolder).map((i) => i.path) };
  };
  if (!isEach) return all.length ? [vault(fileName.replace(/\.zip$/i, "").trim() || "Vault", all)] : [];
  return names.map((name) => vault(name, all.filter((i) => i.path.startsWith(`${name}/`)).map((i) => ({ ...i, path: i.path.slice(name.length + 1) }))));
}

/** "Notes", or "Notes 2" when there is one. */
export function freeName(name: string, taken: string[]): string {
  const used = new Set(taken.map(key));
  for (let nr = 1; ; nr++) if (!used.has(key(nr > 1 ? `${name} ${nr}` : name))) return nr > 1 ? `${name} ${nr}` : name;
}

/** "Plan.md" as "Plan (imported).md". */
export function besides(path: string, nr = 1, word = "imported"): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  return join(parentOf(path), `${stem} (${word}${nr > 1 ? ` ${nr}` : ""})${end}`);
}

/** What to do with a file that is in both and not the same. */
export type Answer = "both" | "mine" | "theirs";

export interface Comparison {
  files: Compared[];
  folders: string[];
}

export interface Compared {
  item: ZipItem;
  /** Where it goes, unless both are kept. */
  path: string;
  state: "new" | "same" | "different";
  /** The one that is there. */
  there?: EntryStat;
  /** Two of these make no sense: settings, and the lists that Quanta writes itself. */
  isSingle?: boolean;
  /** Where it goes when both are kept. */
  copy?: string;
}

const isSame = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
/** Only boxes with a link to a task, as in the file of a list. */
function isListFile(path: string, bytes: Uint8Array): boolean {
  if (!/\.md$/i.test(path)) return false;
  const lines = new TextDecoder().decode(bytes).split("\n").filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => /^- \[.\] \[\[[^\]]+\]\]\s*$/.test(l));
}

/** Calls the work for all, some at the same time. After an error no more is begun, and it ends when those under way have. */
export async function each<T>(all: T[], work: (item: T) => Promise<void>, atOnce = 4) {
  const rest = [...all].reverse();
  const ends = await Promise.allSettled(Array.from({ length: atOnce }, async () => {
    for (let next = rest.pop(); next !== undefined; next = rest.pop()) {
      try {
        await work(next);
      } catch (error) {
        rest.length = 0;
        throw error;
      }
    }
  }));
  const wrong = ends.find((e) => e.status === "rejected");
  if (wrong) throw wrong.reason;
}

/**
 * Compares the files of an import with those of a vault.
 * @param read Reads a file of the vault.
 * @param onProgress How many have been looked at.
 */
export async function compare(found: FoundVault, there: EntryStat[], read: (path: string) => Promise<Uint8Array>, onProgress: (done: number) => void = () => {}, signal?: AbortSignal): Promise<Comparison> {
  const entries = new Map(there.map((e) => [key(e.path), e]));
  const has = (path: string) => entries.has(key(path));
  const moves = await lockedElsewhere(found, there, read);
  const placed = (path: string) => {
    const move = moves.find(([from]) => isSameOrInside(path, from));
    return move ? move[1] + path.slice(move[0].length) : path;
  };

  const result: Compared[] = [];
  /** Two names in the zip can differ only in capitals. */
  const taken = new Set<string>();
  const freeCopy = (path: string) => {
    for (let nr = 1; ; nr++) if (!has(besides(path, nr)) && !taken.has(key(besides(path, nr)))) return besides(path, nr);
  };
  const toRead: Compared[] = [];
  for (const item of found.files) {
    let path = placed(item.path);
    if (taken.has(key(path))) path = freeCopy(path);
    taken.add(key(path));
    const now = entries.get(key(path));
    const one: Compared = { item, path, state: now ? "different" : "new", there: now };
    result.push(one);
    if (now) toRead.push(one);
  }

  let done = result.length - toRead.length;
  onProgress(done);
  await each(toRead, async (one) => {
    signal?.throwIfAborted();
    const { item, path, there: now } = one;
    one.isSingle = /^\.obsidian\//i.test(path);
    if (now!.kind === "file" && item.size <= LARGEST) {
      const theirs = await item.read().catch(() => null);
      if (theirs) {
        const sameAs = async (other: EntryStat | undefined) => other?.kind === "file" && other.size === theirs.length && isSame(theirs, await read(other.path));
        // The second: this file was imported before, and both were kept.
        if ((await sameAs(now)) || (await sameAs(entries.get(key(besides(path)))))) one.state = "same";
        else one.isSingle ||= isListFile(path, theirs);
      }
    }
    onProgress(++done);
  });
  for (const one of result) if (one.state === "different") taken.add(key((one.copy = freeCopy(one.path))));
  return { files: result, folders: found.folders.map(placed) };
}

/** A locked folder has a key of its own, so its files can only go into the same one. Otherwise the whole folder gets another name. */
async function lockedElsewhere({ files }: FoundVault, there: EntryStat[], read: (path: string) => Promise<Uint8Array>): Promise<[string, string][]> {
  const isLock = (path: string) => key(basename(path)) === key(LOCK_FILE) && path.includes("/");
  const locks = new Map(files.filter((f) => isLock(f.path)).map((f) => [key(parentOf(f.path)), f]));
  const now = new Map(there.filter((e) => isLock(e.path)).map((e) => [key(parentOf(e.path)), e]));
  const folders = [...locks.values(), ...now.values()].map((l) => parentOf(l.path)).sort((a, b) => a.length - b.length);
  const moves: [string, string][] = [];
  for (const folder of folders) {
    if (moves.some(([from]) => isSameOrInside(folder, from))) continue;
    if (!there.some((e) => isSameOrInside(e.path, folder)) || !files.some((f) => isSameOrInside(f.path, folder))) continue;
    const [theirs, mine] = [locks.get(key(folder)), now.get(key(folder))];
    if (theirs && mine && isSame(await theirs.read(), await read(mine.path))) continue;
    for (let nr = 1; ; nr++) {
      const to = `${folder} (imported${nr > 1 ? ` ${nr}` : ""})`;
      const lock = now.get(key(to));
      // It is the same one when this was imported before.
      const isIt = theirs ? lock && isSame(await theirs.read(), await read(lock.path)) : !lock;
      if (!isIt && there.some((e) => key(e.path) === key(to))) continue;
      moves.push([folder, to]);
      break;
    }
  }
  return moves;
}

export interface Step {
  item: ZipItem;
  path: string;
  /** The one that it takes the place of. */
  over?: EntryStat;
}

/** What has to be written. Nothing is ever deleted. */
export function stepsFor(compared: Compared[], answer: (one: Compared) => Answer): Step[] {
  return compared.flatMap((one): Step[] => {
    const { item, path, state, there, copy, isSingle } = one;
    if (state === "same") return [];
    if (state === "new") return [{ item, path }];
    const wanted = answer(one);
    if (wanted === "mine" || (wanted === "both" && isSingle)) return [];
    // A folder has this name.
    if (wanted === "both" || there!.kind === "folder") return [{ item, path: copy! }];
    return [{ item, path, over: there }];
  });
}
