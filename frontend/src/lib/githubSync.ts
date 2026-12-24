"use client";

// Shared GitHub sync state per vault, so the ribbon button and the settings page always agree.

import { useEffect, useSyncExternalStore } from "react";
import { api, type GitHubLink, type GitHubSyncResult } from "@/lib/api";

export interface GitHubVaultState {
  link: GitHubLink | null;
  error: string | null;
  syncing: boolean;
}

const EMPTY: GitHubVaultState = { link: null, error: null, syncing: false };
const states = new Map<string, GitHubVaultState>();
const listeners = new Set<() => void>();

function set(vaultId: string, patch: Partial<GitHubVaultState>) {
  states.set(vaultId, { ...(states.get(vaultId) ?? EMPTY), ...patch });
  for (const fn of listeners) fn();
}

export function getGitHubState(vaultId: string) {
  return states.get(vaultId) ?? EMPTY;
}

export async function refreshGitHub(vaultId: string) {
  try {
    set(vaultId, { link: await api.github.get(vaultId), error: null });
  } catch (e) {
    set(vaultId, { error: (e as Error).message });
  }
}

export function setGitHubLink(vaultId: string, link: GitHubLink) {
  set(vaultId, { link, error: null });
}

/** Syncs one vault. Resolves to the result, or throws with GitHub's error message. */
export async function syncGitHub(vaultId: string): Promise<GitHubSyncResult> {
  if (getGitHubState(vaultId).syncing) throw new Error("A sync is already running.");
  set(vaultId, { syncing: true });
  try {
    return await api.github.sync(vaultId);
  } finally {
    set(vaultId, { syncing: false });
    await refreshGitHub(vaultId);
  }
}

/** The GitHub state of a vault, loaded on first use. */
export function useGitHub(vaultId: string) {
  const state = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => getGitHubState(vaultId),
    () => EMPTY,
  );
  useEffect(() => {
    if (!states.has(vaultId)) void refreshGitHub(vaultId);
  }, [vaultId]);
  return state;
}

export const SYNC_INTERVALS = [
  { value: 0, label: "Only when I sync by hand" },
  { value: 5, label: "Every 5 minutes" },
  { value: 15, label: "Every 15 minutes" },
  { value: 30, label: "Every 30 minutes" },
  { value: 60, label: "Every hour" },
  { value: 360, label: "Every 6 hours" },
  { value: 1440, label: "Once a day" },
];

export function intervalLabel(minutes: number) {
  return SYNC_INTERVALS.find((i) => i.value === minutes)?.label ?? `Every ${minutes} minutes`;
}
