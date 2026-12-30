// Writes what an import has planned into a vault, through the same doors as everything else.

import { api, ApiError } from "@/lib/api";
import { LOCK_FILE } from "@/lib/vault/crypto";
import { basename, isMarkdown, key, parentOf } from "@/lib/vault/paths";
import { besides, each, LARGEST, type Step } from "./plan";

export interface Outcome {
  written: number;
  /** With the reason for each. */
  failed: { path: string; why: string }[];
}

/** Text goes in as text, so that it can be searched and has versions. */
function textIn(path: string, bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    // An old note in another encoding is still a note.
    return isMarkdown(path) ? new TextDecoder("windows-1252").decode(bytes) : null;
  }
}

/** No answer, signed out, or the server has a problem: the next file would not get further. */
const isOver = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status === 401 || error.status >= 500);

const parents = (path: string): string[] => (parentOf(path) ? [...parents(parentOf(path)), parentOf(path)] : []);

export const readFrom = (vaultId: string) => async (path: string) => {
  const response = await fetch(api.files.rawUrl(vaultId, path));
  if (!response.ok) throw new Error(`"${path}" could not be read.`);
  return new Uint8Array(await response.arrayBuffer());
};

/** Goes on after a file that the server does not take. Without the server it stops; when it is run again, what is there already counts as the same. */
export async function runImport(vaultId: string, steps: Step[], folders: string[], onProgress: (done: number) => void, signal: AbortSignal): Promise<Outcome> {
  const outcome: Outcome = { written: 0, failed: [] };
  const there = new Set((await api.files.list(vaultId)).map((e) => key(e.path)));
  const wanted = new Map([...folders.flatMap((f) => [...parents(f), f]), ...steps.flatMap((s) => parents(s.path))].map((f) => [key(f), f]));
  // One after the other, those outside first: two files at once must not both make the same folder.
  for (const folder of [...wanted.values()].sort((a, b) => a.split("/").length - b.split("/").length)) {
    signal.throwIfAborted();
    if (!there.has(key(folder))) await api.files.createFolder(vaultId, folder).catch((e) => (isOver(e) ? Promise.reject(e) : undefined));
  }

  const freeName = (path: string) => {
    for (let nr = 1; ; nr++) {
      const name = besides(path, nr, "before import");
      if (there.has(key(name))) continue;
      there.add(key(name));
      return name;
    }
  };

  let done = 0;
  const write = async ({ item, path, over }: Step) => {
    signal.throwIfAborted();
    try {
      if (item.size > LARGEST) throw new Error(`It is larger than ${LARGEST / 1024 / 1024} MB.`);
      const bytes = await item.read();
      const text = textIn(path, bytes);
      const modified = item.modified ?? undefined;
      // Only notes and other text have versions, so anything else stays under another name.
      const kept = over && (text === null || over.binary || key(path).startsWith(".obsidian/")) ? freeName(path) : null;
      if (kept) await api.files.rename(vaultId, over!.path, kept);
      const expected = kept ? 0 : (over?.version ?? 0);
      // Version 0 is for a new file: what was changed since the look at it is not written over.
      try {
        if (text !== null) await api.files.write(vaultId, path, text, expected, true, modified);
        else await api.files.writeRaw(vaultId, path, bytes, { expectedVersion: expected, modified });
      } catch (error) {
        if (kept) await api.files.rename(vaultId, kept, over!.path).catch(() => {});
        throw error;
      }
      outcome.written++;
    } catch (error) {
      if (isOver(error)) throw error;
      outcome.failed.push({ path, why: (error as Error).message });
    }
    onProgress(++done);
  };
  // The key of a locked folder has to be there before its files.
  const isLock = (s: Step) => basename(s.path) === LOCK_FILE;
  await each(steps.filter(isLock), write, 1);
  await each(steps.filter((s) => !isLock(s)), write);
  return outcome;
}
