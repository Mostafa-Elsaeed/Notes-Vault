// What a vault has chosen for its tasks: their folder and the colours of the lists. It is a file in the vault, so all devices follow.

import { changeSettings, parseSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const TASK_SETTINGS = ".obsidian/quanta-lists.json";
const FOLDER = "Tasks";

interface Written {
  folder?: unknown;
  colours?: Record<string, unknown>;
}

export const parseTaskSettings = (text: string): Written => parseSettings(text);

let last = { text: "{}", folder: FOLDER };
/** The folder with the lists. It is read by readSettings first, and is "Tasks" until then. */
export function tasksFolder(vault: Pick<VaultStore, "cachedRead">): string {
  const text = vault.cachedRead(TASK_SETTINGS) ?? "{}";
  if (text !== last.text) {
    const { folder } = parseTaskSettings(text);
    last = { text, folder: typeof folder === "string" && folder.trim() ? folder.trim() : FOLDER };
  }
  return last.folder;
}

export const changeTaskSettings = (vault: VaultStore, change: (was: Written) => Written) => changeSettings(vault, TASK_SETTINGS, (text) => change(parseTaskSettings(text)));
