import { apart } from "./habits";
import { isHabitList } from "./lists";
import { allTasks, type TaskItem } from "./vault";

export interface TaskItems {
  /** Those in the folder for tasks. */
  tasks: TaskItem[];
  habits: TaskItem[];
  /** Both, of what is turned on, and also the boxes in other notes: for reminders and the focus timer. */
  all: TaskItem[];
}

/** @param templates The folder with the templates, whose tasks do not count. */
export function taskItems(vault: Parameters<typeof allTasks>[0], templates: string | null, tasksOn: boolean, habitsOn: boolean): TaskItems {
  const { tasks, habits } = apart(allTasks(vault, templates));
  return {
    tasks: tasks.filter((t) => t.list !== null && !isHabitList(t.list)),
    habits: habitsOn ? habits : [],
    all: [...(tasksOn ? tasks : []), ...(habitsOn ? habits : [])],
  };
}
