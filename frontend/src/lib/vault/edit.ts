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
