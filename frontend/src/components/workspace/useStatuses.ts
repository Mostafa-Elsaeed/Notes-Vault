"use client";

import { useMemo } from "react";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { readStatuses } from "@/lib/tasks/statuses";
import { useVaultSettings } from "./hooks";
import { useWorkspace } from "./WorkspaceContext";

/** The statuses of the open vault, in their order. */
export function useStatuses() {
  const { vault } = useWorkspace();
  const text = useVaultSettings(vault, TASK_SETTINGS);
  return useMemo(() => readStatuses(text), [text]);
}
