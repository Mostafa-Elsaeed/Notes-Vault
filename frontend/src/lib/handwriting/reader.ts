import { useSyncExternalStore } from "react";
import { getAiStatus, readAnswer, subscribeAiStatus } from "@/lib/ai";
import { api, ApiError, type EntryStat } from "@/lib/api";
import { isBoard } from "@/lib/board/file";
import { inkedPdf } from "@/lib/pdf/files";
import { isHidden, key } from "@/lib/vault/paths";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { draw, partsOf } from "./parts";

// Has the AI read what is written by hand, so that search finds it. In the background, some time after the last change.

/** While somebody is writing on a page, every pause would mean reading it again. */
const QUIET_MS = 3 * 60_000;
/** After opening the app, other things come first. */
const START_MS = 5_000;
const AGAIN_MS = 60_000;
const AFTER_PROBLEM_MS = 10 * 60_000;

export interface Reading {
  running: boolean;
  /** Files with handwriting in the vault, and how many of them still have to be read. */
  files: number;
  waiting: number;
  problem: string | null;
  /** Counts up when there is more to find. */
  news: number;
}

const NOTHING: Reading = { running: false, files: 0, waiting: 0, problem: null, news: 0 };
let state = NOTHING;
const listeners = new Set<() => void>();
const update = (change: Partial<Reading>) => {
  if (Object.entries(change).every(([k, v]) => state[k as keyof Reading] === v)) return;
  state = { ...state, ...change };
  for (const fn of listeners) fn();
};
export const useReading = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => state,
    () => NOTHING,
  );

let hurry = async () => {};
/** Somebody is searching: what waits for a pause in the writing is read now. */
export const readNow = () => void hurry();

const wanted = () => {
  const status = getAiStatus();
  return !!status?.available && status.readHandwriting;
};

/** Looks after the handwriting in the open vault until the returned function is called. */
export function followHandwriting(vault: VaultStore, saves: SaveQueue) {
  let stopped = false;
  let running = false;
  let rushed = false;
  let changedMeanwhile = false;
  let failedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done: Map<string, number> | null = null;
  /** When files were changed while the app is open. */
  const changed = new Map<string, number>();
  const stopping = new AbortController();

  const isWritten = (e: EntryStat) => {
    if (e.kind !== "file" || isHidden(e.path) || vault.lockOf(e.path)) return false;
    return isBoard(e.path) || vault.exists(inkedPdf(e.path) ?? "");
  };
  const count = () => {
    const files = vault.getAllEntries().filter(isWritten);
    const waiting = files.filter((e) => done?.get(key(e.path)) !== e.version);
    if (!stopped) update({ files: files.length, waiting: done ? waiting.length : 0 });
    return waiting;
  };
  const later = (ms: number) => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void run(), ms);
  };

  /** False when another device is reading it. */
  const readFile = async (path: string) => {
    // Straight from the server: the text and the version have to belong together.
    const file = await api.files.read(vault.id, path);
    let parts: ReturnType<typeof partsOf> = [];
    try {
      parts = partsOf(path, file.content);
    } catch (e) {
      console.error(`The handwriting in "${path}" could not be read`, e); // a damaged file: there is nothing to find in it
    }
    const list = { path, version: file.version, parts: parts.map(({ key, page }) => ({ key, page })) };
    const missing = new Set((await api.handwriting.sync(vault.id, list)).missing);
    for (const part of parts) {
      if (!missing.delete(part.key)) continue;
      if (stopped || !wanted()) return false;
      const answer = await api.handwriting.read(vault.id, path, part, await draw(part.lines), stopping.signal);
      await readAnswer(answer, () => {});
    }
    if (list.parts.length) {
      const left = await api.handwriting.sync(vault.id, list);
      if (left.missing.length) return false;
    }
    done!.set(key(path), file.version);
    update({ news: state.news + 1 });
    return true;
  };

  const run = async () => {
    clearTimeout(timer);
    if (stopped || running) return;
    running = true;
    let next = 0;
    try {
      done ??= new Map((await api.handwriting.list(vault.id)).map((f) => [key(f.path), f.version]));
      const waiting = count();
      if (!wanted()) return;
      const due = (e: EntryStat) => (rushed ? 0 : (changed.get(key(e.path)) ?? 0) + QUIET_MS - Date.now());
      for (const entry of waiting) {
        const wait = due(entry);
        if (wait > 0) {
          next = Math.min(next || Infinity, wait);
          continue;
        }
        update({ running: true });
        if (saves.hasPending(entry.path)) await saves.flush(entry.path);
        try {
          if (!(await readFile(entry.path))) next = Math.min(next || Infinity, AGAIN_MS);
        } catch (e) {
          const status = e instanceof ApiError ? e.status : null;
          // Deleted or renamed; or read by another device at this moment.
          if (status !== 404 && status !== 409) throw e;
          next = Math.min(next || Infinity, status === 409 ? AGAIN_MS / 4 : AGAIN_MS);
        }
        if (stopped || !wanted()) return;
        update({ problem: null });
        count();
      }
    } catch (e) {
      if (stopped) return;
      const status = e instanceof ApiError ? e.status : null;
      if (status === null) console.error("Handwriting could not be read", e);
      // 429: our own server asks for a break. 0: there is no connection.
      if (status !== 429 && status !== 0) update({ problem: (e as Error).message });
      failedAt = Date.now();
      next = status === 429 || status === 0 ? AGAIN_MS : AFTER_PROBLEM_MS;
    } finally {
      running = false;
      rushed = false;
      if (!stopped) {
        update({ running: false });
        count();
        if (changedMeanwhile) next = Math.min(next || Infinity, QUIET_MS);
        changedMeanwhile = false;
        if (next) later(next);
      }
    }
  };

  const onChange = (e: EntryStat) => {
    if (!isWritten(e)) return;
    changed.set(key(e.path), Date.now());
    count();
    if (running) changedMeanwhile = true;
    else later(QUIET_MS);
  };
  const refs = [
    vault.on("create", onChange),
    vault.on("modify", onChange),
    // The text goes with the file; only the list here has the old name.
    vault.on("rename", (e: EntryStat, from: string) => {
      const version = done?.get(key(from));
      done?.delete(key(from));
      if (version !== undefined) done!.set(key(e.path), version);
      count();
    }),
    vault.on("delete", (e: EntryStat) => {
      done?.delete(key(e.path));
      count();
    }),
  ];
  let before = wanted();
  const unsubscribe = subscribeAiStatus(() => {
    if (wanted() === before) return;
    before = wanted();
    update({ problem: null });
    if (before) later(0);
  });

  hurry = async () => {
    // Called with every letter that is typed.
    if (stopped || running || !done || !wanted() || Date.now() - failedAt < AGAIN_MS / 2) return;
    await saves.flush();
    if (stopped || running || !count().length) return;
    rushed = true;
    await run();
  };
  later(START_MS);
  return () => {
    stopped = true;
    stopping.abort();
    clearTimeout(timer);
    unsubscribe();
    for (const ref of refs) vault.offref(ref);
    hurry = async () => {};
    state = NOTHING;
    for (const fn of listeners) fn();
  };
}
