// The folders that Quanta itself works with: for tasks, habits and templates. They can be hidden with a dot in front of the name,
// as ".tasks", and are still in use then. Their settings follow when they are renamed or moved.

import type { FeatureId } from "@/lib/features";
import { type Period, PERIODS } from "@/lib/periodNotes";
import { changeTaskSettings, readFolders, TASK_SETTINGS } from "@/lib/tasks/settings";
import { periodTemplate, setPeriodTemplate, setTemplateFolder, TEMPLATE_SETTINGS, templateSettings } from "@/lib/templates";
import { readSettings } from "@/lib/vault/edit";
import { basename, isHidden, isSameOrInside, join, key, parentOf } from "@/lib/vault/paths";
import type { FoldersInUse, VaultStore } from "@/lib/vault/VaultStore";

interface OwnFolder {
  id: FeatureId & ("tasks" | "habits" | "templates");
  usual: string;
  file: string;
  read: (settings: string) => string;
  write: (vault: VaultStore, folder: string) => Promise<void>;
}

export const OWN_FOLDERS: OwnFolder[] = [
  { id: "tasks", usual: "Tasks", file: TASK_SETTINGS, read: (text) => readFolders(text).tasks, write: (vault, folder) => changeTaskSettings(vault, (was) => ({ ...was, folder })) },
  { id: "habits", usual: "Habits", file: TASK_SETTINGS, read: (text) => readFolders(text).habits, write: (vault, habits) => changeTaskSettings(vault, (was) => ({ ...was, habits })) },
  { id: "templates", usual: "Templates", file: TEMPLATE_SETTINGS, read: (text) => templateSettings(text).folder, write: setTemplateFolder },
];

/** Its name with a dot in front, or without: "Tasks" and ".tasks", "My lists" and ".My lists". */
export function withDot(path: string, hidden: boolean): string {
  const name = basename(path).replace(/^\.+/, "");
  const usual = OWN_FOLDERS.find((f) => key(f.usual) === key(name))?.usual;
  return join(parentOf(path), hidden ? `.${usual ? usual.toLowerCase() : name}` : (usual ?? name));
}
export const hasDot = (path: string) => isHidden(basename(path));

/** After something was renamed or moved: the settings that have its path get the new one. */
export async function followRename(vault: VaultStore, from: string, to: string) {
  const moved = (path: string) => (isSameOrInside(path, from) ? to + path.slice(from.length) : null);
  // One after the other: two of them are in the same file.
  for (const own of vault.getEntry(to)?.kind === "file" ? [] : OWN_FOLDERS) {
    const folder = moved(own.read(await readSettings(vault, own.file)));
    if (folder) await own.write(vault, folder);
  }
  for (const period of Object.keys(PERIODS) as Period[]) {
    const template = periodTemplate(await readSettings(vault, PERIODS[period].settings));
    const now = template && moved(template);
    if (now) await setPeriodTemplate(vault, period, now);
  }
}

/** For the vault, which reads the notes in them although they are hidden, and tells when something is renamed. */
export const foldersInUse: FoldersInUse = {
  files: [...new Set(OWN_FOLDERS.map((f) => f.file))],
  read: (textOf) => OWN_FOLDERS.map((f) => f.read(textOf(f.file))),
  follow: followRename,
};
