"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { TASK_SETTINGS, tasksFolder } from "@/lib/tasks/settings";
import { readSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** Re-renders the caller whenever anything in the vault changes. */
export function useVaultSnapshot(vault: VaultStore) {
  return useSyncExternalStore(vault.subscribe, vault.getSnapshot, vault.getSnapshot);
}

/** The folder with the lists of tasks. Whoever works out something from the tasks of the vault has to do it again when it changes. */
export function useTasksFolder(vault: VaultStore) {
  useVaultSettings(vault, TASK_SETTINGS);
  return tasksFolder(vault);
}

/** A settings file in the vault, as text; "{}" when there is none. Follows changes from other devices. */
export function useVaultSettings(vault: VaultStore, path: string) {
  const [text, setText] = useState("{}");
  const version = useSyncExternalStore(vault.subscribe, () => vault.getEntry(path)?.version, () => undefined);
  useEffect(() => {
    let cancelled = false;
    void readSettings(vault, path).then((next) => !cancelled && setText(next));
    return () => {
      cancelled = true;
    };
  }, [vault, path, version]);
  return text;
}
