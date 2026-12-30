// Tabs that show something made from many notes, and not a file. Their paths are names that no file can have.

export const TASKS_TAB = "view:tasks";
export const HABITS_TAB = "view:habits";
export const TEMPLATES_TAB = "view:templates";

/** What such a tab is called; null for a file. */
export function viewTitle(path: string | null | undefined): string | null {
  if (path === TASKS_TAB) return "Tasks";
  if (path === HABITS_TAB) return "Habits";
  if (path === TEMPLATES_TAB) return "Templates";
  return null;
}
