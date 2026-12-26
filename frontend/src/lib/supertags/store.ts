import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ApiError } from "@/lib/api";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useFeature } from "@/lib/features";
import { parseSupertags, type Supertag, SUPERTAGS_FILE, writeSupertags } from "./schema";

// The supertags of the open vault. Another device's changes come with the vault's list of files.

const lists = new Map<string, Supertag[]>();
const listeners = new Set<() => void>();
const NONE: Supertag[] = [];
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
function set(vaultId: string, list: Supertag[]) {
  lists.set(vaultId, list);
  for (const fn of listeners) fn();
}

/** None while the admin has them turned off. */
export function useSupertags(vault: VaultStore) {
  const on = useFeature("supertags");
  const list = useSyncExternalStore(
    subscribe,
    useCallback(() => lists.get(vault.id) ?? NONE, [vault.id]),
    () => NONE,
  );
  return on ? list : NONE;
}

/** Reads the list with the vault, and whenever its file changes. */
export function useSupertagLoader(vault: VaultStore, notice: (message: string) => void) {
  const version = useSyncExternalStore(vault.subscribe, () => (vault.loaded ? (vault.getEntry(SUPERTAGS_FILE)?.version ?? 0) : null), () => null);
  useEffect(() => {
    if (version === null) return;
    let cancelled = false;
    (version ? vault.refresh(SUPERTAGS_FILE).then(parseSupertags) : Promise.resolve(NONE)).then(
      (list) => !cancelled && set(vault.id, list),
      (e: Error) => !cancelled && notice(`The supertags could not be read: ${e.message}`),
    );
    return () => {
      cancelled = true;
    };
  }, [vault, version, notice]);
}

/** Changes the list as it is on the server now. */
async function change(vault: VaultStore, edit: (list: Supertag[]) => Supertag[]) {
  for (let attempt = 0; ; attempt++) {
    try {
      const exists = vault.exists(SUPERTAGS_FILE);
      const list = edit(exists ? parseSupertags(await vault.refresh(SUPERTAGS_FILE)) : []);
      if (exists) await vault.modify(SUPERTAGS_FILE, writeSupertags(list));
      else await vault.create(SUPERTAGS_FILE, writeSupertags(list), { fresh: true });
      set(vault.id, list);
      return;
    } catch (error) {
      if (attempt >= 3 || !(error instanceof ApiError && error.status === 409)) throw error;
    }
  }
}

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const saveSupertag = (vault: VaultStore, supertag: Supertag) =>
  change(vault, (list) => [...list.filter((s) => !isSame(s.tag, supertag.tag)), supertag].sort((a, b) => a.tag.localeCompare(b.tag)));

/** The notes keep their properties. */
export const removeSupertag = (vault: VaultStore, tag: string) => change(vault, (list) => list.filter((s) => !isSame(s.tag, tag)));
