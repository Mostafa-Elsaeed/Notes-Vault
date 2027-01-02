// Which tasks in a vault came from a connected account (Google now). The server knows; here it is kept only while the app is open,
// so the views can show a "from Google" label and keep such a task from being changed, as it is changed only where it was made.

import { useEffect } from "react";
import { api, type CalendarProvider } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { createStore } from "@/lib/store";
import { key } from "@/lib/vault/paths";

/** By vault, the provider of each imported task by its path key. An empty object means nothing came from an account. */
type ByVault = Record<string, Record<string, CalendarProvider>>;

const store = createStore<ByVault>({});
/** The vaults whose list is loaded or being loaded, so it is asked for once. */
const loading = new Set<string>();

/** The provider a task came from, by its path and regardless of its letter case, or null when it is the vault's own. */
export const providerIn = (map: Record<string, CalendarProvider> | undefined, path: string): CalendarProvider | null => map?.[key(path)] ?? null;

/** Reads the imported tasks of a vault from the server and keeps them. Also used to refresh after a sync. */
export async function loadImported(vaultId: string): Promise<void> {
  const map: Record<string, CalendarProvider> = {};
  for (const t of await api.calendars.importedTasks(vaultId)) map[t.pathKey] = t.provider;
  store.set({ ...store.get(), [vaultId]: map });
}

/**
 * Loads the imported tasks of a vault once, and returns how to find the provider of one by its path.
 * Null when the feature is off or the task was not imported.
 */
export function useImported(vaultId: string): (path: string) => CalendarProvider | null {
  const on = useFeature("taskSync");
  const all = store.use();
  useEffect(() => {
    if (!on || loading.has(vaultId) || store.get()[vaultId]) return;
    loading.add(vaultId);
    void loadImported(vaultId).catch(() => {}).finally(() => loading.delete(vaultId));
  }, [on, vaultId]);
  const map = all[vaultId];
  return (path) => (on ? providerIn(map, path) : null);
}
