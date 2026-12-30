import { useMemo } from "react";
import { useFeature } from "@/lib/features";
import { apart } from "@/lib/tasks/habits";
import { isHabitList } from "@/lib/tasks/lists";
import { allTasks, type TaskItem } from "@/lib/tasks/vault";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { useTemplateFolder } from "./TemplateDialogs";
import { useWorkspace } from "./WorkspaceContext";

interface TaskItems {
  /** Those in the folder for tasks. The habits are among them only while these have no page. */
  tasks: TaskItem[];
  habits: TaskItem[];
  /** Both, of what is turned on, and also the boxes in other notes: for reminders and the focus timer. */
  all: TaskItem[];
}

/** The tasks and the habits of the open vault, as they are now. */
export function useTaskItems(): TaskItems {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  const templates = useTemplateFolder(vault);
  const folders = useTaskFolders(vault);
  const tasksOn = useFeature("tasks");
  const habitsOn = useFeature("habits");
  return useMemo(() => {
    const all = allTasks(vault, templates);
    // Without their page, habits are tasks that repeat.
    if (!habitsOn) return { tasks: all.filter((t) => t.list !== null), habits: [], all };
    const { tasks, habits } = apart(all);
    return { tasks: tasks.filter((t) => t.list !== null && !isHabitList(t.list)), habits, all: tasksOn ? all : habits };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  }, [vault, templates, folders, snapshot, tasksOn, habitsOn]);
}
