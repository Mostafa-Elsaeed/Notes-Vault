// What a vault has chosen for its tasks and habits: their folders the colours of the lists, and the statuses. It is a file in the vault, so all devices follow.

import { changeSettings, parseSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const TASK_SETTINGS = ".obsidian/quanta-lists.json";

interface Written {
  /** For the tasks. */
  folder?: unknown;
  habits?: unknown;
  colours?: Record<string, unknown>;
  /** In their order. */
  statuses?: unknown;
  /** See reminderChoices.ts. */
  reminders?: unknown;
  /** See missed.ts. */
  missed?: unknown;
  /** See lib/prayers/habits.ts. */
  prayers?: unknown;
}
export interface TaskFolders {
  tasks: string;
  habits: string;
}

export const parseTaskSettings = (text: string): Written => parseSettings(text);

const folderIn = (written: unknown, usual: string) => (typeof written === "string" && written.trim() ? written.trim() : usual);
export function readFolders(text: string): TaskFolders {
  const { folder, habits } = parseTaskSettings(text);
  return { tasks: folderIn(folder, "Tasks"), habits: folderIn(habits, "Habits") };
}

let last = { text: "{}", folders: readFolders("{}") };
/** The folders with the lists. They are read by readSettings first, and are the usual ones until then. The same object as long as nothing changes. */
export function taskFolders(vault: Pick<VaultStore, "cachedRead">): TaskFolders {
  const text = vault.cachedRead(TASK_SETTINGS) ?? "{}";
  if (text !== last.text) last = { text, folders: readFolders(text) };
  return last.folders;
}

export const changeTaskSettings = (vault: VaultStore, change: (was: Written) => Written) => changeSettings(vault, TASK_SETTINGS, (text) => change(parseTaskSettings(text)));
