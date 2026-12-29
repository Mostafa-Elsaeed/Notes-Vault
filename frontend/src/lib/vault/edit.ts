import { ApiError } from "@/lib/api";
import type { SaveQueue } from "./SaveQueue";
import type { VaultStore } from "./VaultStore";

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

/** A settings file in the vault, as text; "{}" when there is none. */
export const readSettings = (vault: VaultStore, path: string) => (vault.exists(path) ? vault.refresh(path).catch(() => "{}") : Promise.resolve("{}"));

/** What is in a settings file. A broken one counts as empty. */
export function parseSettings(text: string): Record<string, unknown> {
  try {
    const found: unknown = JSON.parse(text);
    return found && typeof found === "object" && !Array.isArray(found) ? (found as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** @param change Gets the text of the file, and gives what will be in it; null when it stays as it is. */
export async function changeSettings(vault: VaultStore, path: string, change: (text: string) => object | null) {
  const text = await readSettings(vault, path);
  const wanted = change(text);
  if (!wanted) return;
  const next = JSON.stringify(wanted, null, 2);
  if (!vault.exists(path)) await vault.create(path, next);
  else if (next !== text) await vault.modify(path, next);
}
