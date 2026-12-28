"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { readSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** Re-renders the caller whenever anything in the vault changes. */
export function useVaultSnapshot(vault: VaultStore) {
  return useSyncExternalStore(vault.subscribe, vault.getSnapshot, vault.getSnapshot);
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
