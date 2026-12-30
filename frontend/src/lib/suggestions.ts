"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api, type Suggestion } from "@/lib/api";

// Changes that connected AI apps suggested for the open vault and that wait for the user's review.

const lists = new Map<string, Suggestion[]>();
const listeners = new Set<() => void>();
const NONE: Suggestion[] = [];
const POLL_MS = 15_000;

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Reloads the list and returns what is new since the last time. */
export async function refreshSuggestions(vaultId: string) {
  const known = new Set((lists.get(vaultId) ?? NONE).map((s) => s.id));
  const list = await api.suggestions.list(vaultId);
  lists.set(vaultId, list);
  for (const fn of listeners) fn();
  return list.filter((s) => !known.has(s.id));
}

export function useSuggestions(vaultId: string) {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => lists.get(vaultId) ?? NONE, [vaultId]),
    () => NONE,
  );
}

/** Looks for new suggestions with the vault, when the window gets the focus, and every few seconds while it is visible. */
export function useSuggestionLoader(vaultId: string, onNew: (suggestions: Suggestion[]) => void) {
  useEffect(() => {
    const load = () => {
      if (document.visibilityState !== "visible") return;
      refreshSuggestions(vaultId).then(
        (fresh) => fresh.length > 0 && onNew(fresh),
        () => {},
      );
    };
    load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [vaultId, onNew]);
}
