// Tabs that show something made from many notes, and not a file. Their paths are names that no file can have.

import { tabTag } from "@/lib/supertags/tab";

export const TASKS_TAB = "view:tasks";
export const TEMPLATES_TAB = "view:templates";

/** What such a tab is called; null for a file. */
export function viewTitle(path: string | null | undefined): string | null {
  if (path === TASKS_TAB) return "Tasks";
  if (path === TEMPLATES_TAB) return "Templates";
  const tag = tabTag(path);
  return tag === null ? null : `#${tag}`;
}
