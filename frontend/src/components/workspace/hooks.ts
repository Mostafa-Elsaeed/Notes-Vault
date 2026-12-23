"use client";

import { useSyncExternalStore } from "react";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** Re-renders the caller whenever anything in the vault changes. */
export function useVaultSnapshot(vault: VaultStore) {
  return useSyncExternalStore(vault.subscribe, vault.getSnapshot, vault.getSnapshot);
}
