"use client";

// What a task's note says in its first line, as fields above its text.

import { useEffect, useState, useSyncExternalStore } from "react";
import { TaskDraft } from "@/lib/tasks/draft";
import { INBOX, isWhole, type TaskItem, tasksIn } from "@/lib/tasks/vault";
import { useTasksFolder, useVaultSnapshot } from "./hooks";
import { DoneButton, TaskFields } from "./TaskFields";
import { Chip } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

/** The task that a note is, or null for any other note. */
export function useTaskOf(path: string): TaskItem | null {
  const { vault } = useWorkspace();
  useVaultSnapshot(vault);
  useTasksFolder(vault);
  const meta = vault.lockOf(path) === null ? vault.getFileCache(path) : undefined;
  return (meta && tasksIn(vault, path, meta).find(isWhole)) ?? null;
}

/** Always the same note: another one gets a new card. */
export function TaskCard({ item }: { item: TaskItem }) {
  const ws = useWorkspace();
  const [draft] = useState(() => new TaskDraft(ws, item, (error) => ws.notice(error.message), () => {}));
  const edits = useSyncExternalStore(draft.subscribe, draft.getEdits, draft.getEdits);
  useEffect(() => () => void draft.save(), [draft]);
  const status = edits.status ?? item.status;
  return (
    <section className={`task-note is-${status}`} aria-label="Task" onBlur={() => Object.keys(draft.getEdits()).length > 0 && void draft.save()}>
      <TaskFields
        item={item}
        task={{ ...item.task, ...edits.task }}
        status={status}
        list={item.list ?? INBOX}
        onTask={(t) => draft.change({ task: t }, "due" in t || "time" in t ? "later" : "now")}
        onStatus={(s) => draft.change({ status: s }, "now")}
        onList={(l) => void draft.moveTo(l)}
      />
      <footer>
        <DoneButton status={status} onStatus={(s) => draft.change({ status: s }, "now")} />
        {item.task.finished && status === "done" && <span>Done on {item.task.finished}</span>}
        {item.tags.map((tag) => (
          <Chip key={tag}>#{tag}</Chip>
        ))}
      </footer>
    </section>
  );
}
