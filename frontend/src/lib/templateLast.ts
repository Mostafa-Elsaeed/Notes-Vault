// What was chosen last for a new note, on this device: the template, and the folder for the notes of each.

import type { VaultStore } from "@/lib/vault/VaultStore";

interface Last {
  template?: string;
  folders?: Record<string, string>;
}
const lastKey = (vault: Pick<VaultStore, "id">) => `notesvault.templates.${vault.id}`;

export function readLast(vault: Pick<VaultStore, "id">): Last {
  try {
    return (JSON.parse(localStorage.getItem(lastKey(vault)) ?? "{}") as Last | null) ?? {};
  } catch {
    return {};
  }
}
export const keepLast = (vault: Pick<VaultStore, "id">, template: string, folder: string) =>
  localStorage.setItem(lastKey(vault), JSON.stringify({ template, folders: { ...readLast(vault).folders, [template]: folder } }));

export const foldersFor = (vault: Pick<VaultStore, "getVisibleEntries" | "isClosed">) =>
  vault.getVisibleEntries().filter((e) => e.kind === "folder" && !vault.isClosed(e.path)).map((e) => e.path).sort((a, b) => a.localeCompare(b));
