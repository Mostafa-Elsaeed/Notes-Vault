"use client";

// Writing a new task, on the page with all tasks or in a window from anywhere, and changing one.

import { useEffect, useState } from "react";
import { useFeature, useHasTasks } from "@/lib/features";
import { createStore } from "@/lib/store";
import type { Preset } from "@/lib/tasks/board";
import { plain, type Task } from "@/lib/tasks/format";
import { isHabitList } from "@/lib/tasks/lists";
import { type PageKind, tasksLook } from "@/lib/tasks/look";
import { sentenceOfTask } from "@/lib/tasks/sentence";
import { isWhole, makeNote, readDetails, removeTask, saveTask, type TaskItem, writeDetails } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { offerUndo, withUndo } from "@/lib/vault/undo";
import { TASKS_TAB } from "@/lib/viewTab";
import { FocusTimer } from "./FocusTimer";
import { MissedPanel } from "./Missed";
import { TaskAdd } from "./TaskAdd";
import { TaskKeeper } from "./TaskSettings";
import { HERE, TaskFields } from "./TaskFields";
import { TaskSays } from "./TaskSays";
import { Modal } from "./ui";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

type Request = { kind: "add"; preset?: Preset } | { kind: "edit"; item: TaskItem };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const askForTask = (preset?: Preset) => dialog.set({ kind: "add", preset });
export const editTask = (item: TaskItem) => dialog.set({ kind: "edit", item });
export function openTasks(ws: Pick<Workspace, "openFile" | "activeLeaf">, kind?: PageKind) {
  if (kind) tasksLook.set(ws.activeLeaf.id, { kind });
  ws.openFile(TASKS_TAB);
}

export function TaskDialogs() {
  const request = dialog.use();
  const on = useHasTasks();
  const focusOn = useFeature("focus");
  const missedOn = useFeature("missed");
  if (!on) return null;
  return (
    <>
      <TaskKeeper />
      {missedOn && <MissedPanel />}
      {focusOn && <FocusTimer />}
      {request?.kind === "edit" && <EditTask item={request.item} />}
      {request?.kind === "add" && (
        <Modal title="New task" onClose={close}>
          <TaskAdd preset={request.preset} autoFocus onAdded={close} />
        </Modal>
      )}
    </>
  );
}

function EditTask({ item }: { item: TaskItem }) {
  const ws = useWorkspace();
  const [task, setTask] = useState(item.task);
  const now = item.list ?? HERE;
  const [list, setList] = useState(now);
  const [status, setNewStatus] = useState(item.status);
  const [busy, setBusy] = useState(false);
  /** Null until they are read, and for a line of a note, which has no room for them. */
  const [details, setDetails] = useState<{ before: string; now: string } | null>(null);
  useEffect(() => {
    if (!isWhole(item)) return;
    readDetails(ws, item.path).then(
      (text) => setDetails({ before: text, now: text }),
      (error) => ws.notice((error as Error).message),
    );
    // Only once: what is typed must stay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = (change: Partial<Task>) => setTask((t) => ({ ...t, ...change }));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      close();
    } catch (error) {
      ws.notice((error as Error).message);
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const written = { ...task, body: task.body.replace(/\s+/g, " ").trim() };
      if (details && details.now !== details.before) await writeDetails(ws, item.path, details.before, details.now);
      await saveTask(ws, item, { task: written, status, list: list === now ? undefined : list });
    });

  return (
    <Modal title="Task" onClose={close}>
      <form
        className="task-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (task.body.trim()) void save();
        }}
      >
        <input className="modal-input" dir="auto" aria-label="Text" autoFocus value={task.body} onChange={(e) => set({ body: e.target.value })} />
        <TaskFields item={item} task={task} status={status} list={list} onTask={set} onStatus={setNewStatus} onList={setList} />
        <TaskSays>{sentenceOfTask({ ...task, title: task.body, status, list: list === HERE ? null : list, isHabit: isHabitList(list) })}</TaskSays>
        {details && (
          <label className="task-edit-details">
            Description
            <textarea className="modal-input" dir="auto" aria-label="Description" placeholder="Write a description, notes or links…" rows={6} value={details.now} onChange={(e) => setDetails({ ...details, now: e.target.value })} />
          </label>
        )}
        <div className="modal-button-container">
          <button type="submit" className="mod-cta" disabled={busy || !task.body.trim()}>
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              openTask(ws, item);
              close();
            }}
          >
            Open note
          </button>
          {!isWhole(item) && (
            <button type="button" disabled={busy} title="Gives it room for details" onClick={() => void run(async () => ws.openFile(await makeNote(ws, item)))}>
              Make it a note
            </button>
          )}
          <button type="button" className="mod-warning" disabled={busy} onClick={() => void deleteTask(ws, item, run)}>
            Delete
          </button>
        </div>
      </form>
    </Modal>
  );
}

export const openTask = (ws: Pick<Workspace, "openFile">, item: Pick<TaskItem, "path" | "index">, newLeaf = false) => ws.openFile(item.path, { newLeaf, to: isWhole(item) ? undefined : { task: item.index } });

export async function deleteTask(ws: Workspace, item: TaskItem, run: (work: () => Promise<unknown>) => Promise<void>) {
  const what = isWhole(item) ? `Delete the note "${item.path}" with its details?` : `Delete "${plain(item.task.body)}" and what is below it in "${stem(item.path)}"?`;
  const sure = await ws.askConfirm("Delete task", what, "Delete");
  if (sure) await run(async () => offerUndo(ws, `"${item.title}" was deleted.`, await withUndo(ws, item.path, () => removeTask(ws, item))));
}
