// The lists of the tasks and those of the habits: each kind has its own folder. The name of a list of habits starts with a sign that no file can have,
// so that "Home" of the tasks and "Home" of the habits are two lists, and everything else can treat them the same.

import { isSameOrInside, join, key, parentOf } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { taskFolders } from "./settings";

const OF_HABITS = ":";
export const INBOX = "Inbox";
export const habitList = (name: string) => `${OF_HABITS}${name}`;
export const isHabitList = (list: string | null) => !!list?.startsWith(OF_HABITS);
/** As it is shown, and as it is written in the note of a task. */
export const listName = (list: string) => (isHabitList(list) ? list.slice(OF_HABITS.length) : list);
/** What it is called for the user. A habit that is in none of the routines is in the inbox. */
export const listLabel = (list: string) => (key(list) === key(habitList(INBOX)) ? "No routine" : listName(list));
/** The one of these with this name, or else a new one. */
export const listCalled = (name: string, lists: string[], ofHabits = false) => lists.find((l) => key(listName(l)) === key(name)) ?? (ofHabits ? habitList(name) : name);

export type ReadingOne = Pick<VaultStore, "cachedRead" | "getEntry">;

const inFolder = (vault: ReadingOne, list: string, name: string) => join(taskFolders(vault)[isHabitList(list) ? "habits" : "tasks"], name);
export const listPath = (vault: ReadingOne, list: string) => inFolder(vault, list, `${listName(list)}.md`);
/** A list has a file, and a folder with the tasks that are notes. */
export const folderOf = (vault: ReadingOne, list: string) => inFolder(vault, list, listName(list));

/** Which of the two folders a file is in. One can be in the other: then the inner one counts. */
function homeOf(vault: ReadingOne, path: string): { folder: string; list: (name: string) => string } | null {
  const { tasks, habits } = taskFolders(vault);
  const homes = [{ folder: tasks, list: (name: string) => name }, { folder: habits, list: habitList }].filter(({ folder }) => isSameOrInside(path, folder));
  return homes.sort((a, b) => b.folder.length - a.folder.length)[0] ?? null;
}
export const isList = (vault: ReadingOne, path: string) => homeOf(vault, path) !== null;
/** The list of a task that is a note: that of its folder, and the inbox for one beside the lists. Null in no folder of lists. */
export function listOfNote(vault: ReadingOne, path: string): string | null {
  const home = homeOf(vault, path);
  return home && home.list(parentOf(path).slice(home.folder.length + 1) || INBOX);
}
/** The list that a file is itself. */
export function listOfFile(vault: ReadingOne, path: string): string | null {
  const home = homeOf(vault, path);
  return home && home.list(path.slice(home.folder.length + 1, -3));
}

/** The list that got another name when its file or its folder did. Null for anything else, such as a move into another kind of list. */
export function listRenamed(vault: ReadingOne, from: string, to: string): { from: string; to: string } | null {
  const [was, is] = [from, to].map((path) => {
    const home = homeOf(vault, path);
    const name = home && path.slice(home.folder.length + 1).replace(/\.md$/i, "");
    return name ? home!.list(name) : null;
  });
  return was && is && was !== is && isHabitList(was) === isHabitList(is) ? { from: was, to: is } : null;
}

/** Where the file of a list is, or will be. */
export function listFile(vault: ReadingOne & Pick<VaultStore, "getMarkdownFiles">, list: string) {
  const wanted = listPath(vault, list);
  const found = vault.getMarkdownFiles().find((f) => key(f.path) === key(wanted));
  return { path: found?.path ?? wanted, isThere: !!found };
}
