// What a vault has chosen for its tasks: their folder and the colours of the lists. It is a file in the vault, so all devices follow.

import { readSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const TASK_SETTINGS = ".obsidian/quanta-lists.json";
const FOLDER = "Tasks";

interface Written {
  folder?: unknown;
  colours?: Record<string, unknown>;
}

export function parseTaskSettings(text: string): Written {
  try {
    const found: unknown = JSON.parse(text);
    return found && typeof found === "object" ? found : {};
  } catch {
    return {};
  }
}

let last = { text: "{}", folder: FOLDER };
/** The folder with the lists. It is read by {@link readSettings} first, and is "Tasks" until then. */
export function tasksFolder(vault: Pick<VaultStore, "cachedRead">): string {
  const text = vault.cachedRead(TASK_SETTINGS) ?? "{}";
  if (text !== last.text) {
    const { folder } = parseTaskSettings(text);
    last = { text, folder: typeof folder === "string" && folder.trim() ? folder.trim() : FOLDER };
  }
  return last.folder;
}

export async function changeTaskSettings(vault: VaultStore, change: (was: Written) => Written) {
  const text = await readSettings(vault, TASK_SETTINGS);
  const next = JSON.stringify(change(parseTaskSettings(text)), null, 2);
  if (!vault.exists(TASK_SETTINGS)) await vault.create(TASK_SETTINGS, next);
  else if (next !== text) await vault.modify(TASK_SETTINGS, next);
}
