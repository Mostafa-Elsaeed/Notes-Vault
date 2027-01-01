import { useMemo } from "react";
import { useFeature } from "@/lib/features";
import { type TaskItems, taskItems } from "@/lib/tasks/items";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { useTemplateFolder } from "./TemplateDialogs";
import { useWorkspace } from "./WorkspaceContext";

/** The tasks and the habits of the open vault, as they are now. */
export function useTaskItems(): TaskItems {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  const templates = useTemplateFolder(vault);
  const folders = useTaskFolders(vault);
  const tasksOn = useFeature("tasks");
  const habitsOn = useFeature("habits");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  return useMemo(() => taskItems(vault, templates, tasksOn, habitsOn), [vault, templates, folders, snapshot, tasksOn, habitsOn]);
}
