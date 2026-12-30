import { apart } from "./habits";
import { isHabitList } from "./lists";
import { allTasks, type TaskItem } from "./vault";

export interface TaskItems {
  /** Those in the folder for tasks. The habits are among them only while these have no page. */
  tasks: TaskItem[];
  habits: TaskItem[];
  /** Both, of what is turned on, and also the boxes in other notes: for reminders and the focus timer. */
  all: TaskItem[];
}

/** @param templates The folder with the templates, whose tasks do not count. */
export function taskItems(vault: Parameters<typeof allTasks>[0], templates: string | null, tasksOn: boolean, habitsOn: boolean): TaskItems {
  const all = allTasks(vault, templates);
  // Without their page, habits are tasks that repeat.
  if (!habitsOn) return { tasks: all.filter((t) => t.list !== null), habits: [], all };
  const { tasks, habits } = apart(all);
  return { tasks: tasks.filter((t) => t.list !== null && !isHabitList(t.list)), habits, all: tasksOn ? all : habits };
}
