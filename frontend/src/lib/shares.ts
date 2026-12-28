"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api, type NoteShare } from "@/lib/api";
import { isSameOrInside, key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

// The open vault's public links, shared by the note header, the share dialog and the settings page.

const lists = new Map<string, NoteShare[]>();
const listeners = new Set<() => void>();
const NONE: NoteShare[] = [];

function set(vaultId: string, list: NoteShare[]) {
  lists.set(vaultId, list);
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const refreshShares = async (vaultId: string) => set(vaultId, await api.shares.list(vaultId));

export async function saveShare(vaultId: string, path: string, change: { password?: string; removePassword?: boolean } = {}) {
  const share = await api.shares.save(vaultId, path, change);
  await refreshShares(vaultId);
  return share;
}

export async function removeShare(vaultId: string, path: string) {
  await api.shares.remove(vaultId, path);
  await refreshShares(vaultId);
}

export function useShares(vaultId: string) {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => lists.get(vaultId) ?? NONE, [vaultId]),
    () => NONE,
  );
}

/** Loads the list with the vault, and again when a shared note may have moved or gone. */
export function useShareLoader(vault: VaultStore) {
  useEffect(() => {
    const load = () => void refreshShares(vault.id).catch(() => {});
    load();
    const refs = [vault.on("rename", load), vault.on("delete", load)];
    return () => refs.forEach((ref) => vault.offref(ref));
  }, [vault]);
}

/** The shared folder that makes this note or folder public as well. */
export const shareAround = (shares: NoteShare[], path: string) =>
  shares.find((s) => s.isFolder && key(s.path) !== key(path) && isSameOrInside(path, s.path));

/** The token in the address of a shared page, /s/<token> */
export const tokenIn = (pathname: string) => pathname.split("/")[2] ?? "";

export const shareUrl = (share: NoteShare) => `${location.origin}/s/${share.token}`;

/** Copies text; also works on plain-HTTP servers, where browsers do not offer the clipboard API. */
export async function copyText(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Could not copy. Select the link and copy it yourself.");
}
