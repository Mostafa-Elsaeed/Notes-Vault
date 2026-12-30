// Habits were in a list of the tasks until they got a folder of their own. This takes them there, once for each vault.

import { key } from "@/lib/vault/paths";
import { INBOX, folderOf, habitList, listFile } from "./lists";
import { changeTaskSettings, parseTaskSettings, TASK_SETTINGS, taskFolders } from "./settings";
import { moveToList, type Where, wholeNotes } from "./vault";

const OLD_LIST = "Habits";

/** @returns How many there were. */
export async function moveOldHabits(where: Where): Promise<number> {
  const { vault } = where;
  if (parseTaskSettings(vault.cachedRead(TASK_SETTINGS) ?? "{}").habits !== undefined) return 0;
  const old = wholeNotes(vault).filter(({ list, task }) => key(list!) === key(OLD_LIST) && task.repeat !== null);
  if (!old.length) return 0;
  for (const habit of old) await moveToList(where, habit, habitList(INBOX));
  // Whatever else is there stays.
  const file = listFile(vault, OLD_LIST);
  if (file.isThere && !(vault.cachedRead(file.path) ?? "x").trim()) await vault.delete(file.path);
  const folder = folderOf(vault, OLD_LIST);
  if (vault.exists(folder) && !vault.getAllEntries().some((e) => key(e.path).startsWith(`${key(folder)}/`))) await vault.delete(folder);
  // Written last: when something goes wrong, the rest follows the next time.
  await changeTaskSettings(vault, (was) => ({ ...was, habits: taskFolders(vault).habits }));
  return old.length;
}
