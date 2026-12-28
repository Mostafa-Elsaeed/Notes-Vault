import { useSyncExternalStore } from "react";
import { api, ApiError, type VoiceJob, type VoiceStatus } from "@/lib/api";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { insertText, removePlaceholder } from "./notes";

// Recordings that the server is turning into text. When one is ready, this puts the text into its note.

const POLL_MS = 2_500;
const NONE: VoiceJob[] = [];

let status: VoiceStatus | null = null;
let jobs: VoiceJob[] = NONE;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useVoiceStatus = () => useSyncExternalStore(subscribe, () => status, () => null);
export const useVoiceJobs = () => useSyncExternalStore(subscribe, () => jobs, () => NONE);

export async function refreshVoiceStatus() {
  status = await api.voice.status();
  changed();
}

/** Changes a note through the vault, on top of what other devices and this one have written. Tries again when both write at once. */
export async function editNote(vault: VaultStore, saves: SaveQueue, path: string, edit: (text: string) => string | null) {
  for (let attempt = 0; ; attempt++) {
    await saves.flush(path);
    const text = edit(await vault.refresh(path));
    if (text === null) return false;
    try {
      await vault.modify(path, text);
      return true;
    } catch (error) {
      if (attempt >= 3 || !(error instanceof ApiError && error.status === 409)) throw error;
    }
  }
}

/** Follows the jobs of the open vault until the returned function is called. */
export function followJobs(vault: VaultStore, saves: SaveQueue, notice: (message: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let busy = false;

  const deliver = async (job: VoiceJob) => {
    if (vault.exists(job.notePath) && !vault.isClosed(job.notePath)) {
      await editNote(vault, saves, job.notePath, (text) => insertText(text, job.id, job.result ?? ""));
    }
    if (job.transcriptPath) await vault.refresh(job.transcriptPath).catch(() => {});
    await api.voice.remove(job.id).catch(() => {});
    if (job.message) notice(job.message);
  };

  const check = async () => {
    if (stopped || busy || document.visibilityState !== "visible") return;
    busy = true;
    clearTimeout(timer);
    try {
      const before = jobs;
      const all = (await api.voice.jobs()).filter((j) => j.vaultId === vault.id);
      if (stopped) return;
      jobs = all;
      changed();
      for (const job of all.filter((j) => j.status === "ready")) await deliver(job);
      // The server, or the app on another device, was faster.
      for (const job of before.filter((j) => !all.some((x) => x.id === j.id))) {
        await saves.flush(job.notePath);
        for (const path of [job.notePath, job.transcriptPath]) if (path && vault.exists(path) && !vault.isClosed(path)) await vault.refresh(path);
      }
      if (all.some((j) => j.status === "ready")) {
        jobs = all.filter((j) => j.status !== "ready");
        changed();
      }
    } catch (error) {
      // Not for this account, as in a demo.
      if (error instanceof ApiError && error.status === 403) stopped = true;
      else console.error("Could not look after recordings", error);
    } finally {
      busy = false;
      if (!stopped && jobs.some((j) => j.status !== "failed")) timer = setTimeout(() => void check(), POLL_MS);
    }
  };

  recheck = () => void check();
  void check();
  document.addEventListener("visibilitychange", recheck);
  const listener = recheck;
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", listener);
    jobs = NONE;
  };
}

let recheck = () => {};

export async function addJob(vaultId: string, job: Parameters<typeof api.voice.add>[1]) {
  jobs = [...jobs, await api.voice.add(vaultId, job)];
  changed();
  recheck();
}

export async function retryJob(id: string) {
  await api.voice.retry(id);
  recheck();
}

export async function cancelJob(vault: VaultStore, saves: SaveQueue, job: VoiceJob) {
  await api.voice.remove(job.id).catch((e) => {
    if (!(e instanceof ApiError && e.status === 404)) throw e;
  });
  jobs = jobs.filter((j) => j.id !== job.id);
  changed();
  if (vault.exists(job.notePath) && !vault.isClosed(job.notePath)) {
    await editNote(vault, saves, job.notePath, (text) => removePlaceholder(text, job.id));
  }
}
