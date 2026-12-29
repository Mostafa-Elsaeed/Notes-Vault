"use client";

// Writing a new task, on the page with all tasks or in a window from anywhere, and changing one.

import { ListTodo } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { useFeature } from "@/lib/features";
import { createStore } from "@/lib/store";
import { type Preset, PRIORITIES, priorityOf, STATUSES } from "@/lib/tasks/board";
import { plain, type Task, withDue, writeTask } from "@/lib/tasks/format";
import { setTasksLook, type TasksKind } from "@/lib/tasks/look";
import { changeTask, finishedOn, isList, moveToList, removeTask, type TaskItem, TASKS_FOLDER } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { TASKS_TAB } from "@/lib/viewTab";
import { TaskAdd, useLists } from "./TaskAdd";
import { Modal } from "./ui";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

type Request = { kind: "add"; preset?: Preset } | { kind: "edit"; item: TaskItem };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const askForTask = (preset?: Preset) => dialog.set({ kind: "add", preset });
export const editTask = (item: TaskItem) => dialog.set({ kind: "edit", item });
export function openTasks(ws: Pick<Workspace, "openFile">, kind?: TasksKind) {
  if (kind) setTasksLook({ kind });
  ws.openFile(TASKS_TAB);
}

export function TasksRibbonButton() {
  const ws = useWorkspace();
  const { hint } = useKeyHint();
  return (
    <button className="clickable-icon side-dock-ribbon-action" aria-label="Tasks" title={`Tasks${hint("tasks:open")}`} onClick={() => openTasks(ws)}>
      <ListTodo size={18} />
    </button>
  );
}

export function TaskDialogs() {
  const request = dialog.use();
  const on = useFeature("tasks");
  if (!request || !on) return null;
  if (request.kind === "edit") return <EditTask item={request.item} />;
  return (
    <Modal title="New task" onClose={close}>
      <TaskAdd preset={request.preset} autoFocus onAdded={close} />
    </Modal>
  );
}

/** What it is in when that is not a list. No list can have this name. */
const HERE = "/";

function EditTask({ item }: { item: TaskItem }) {
  const ws = useWorkspace();
  const lists = useLists();
  const [task, setTask] = useState(item.task);
  const now = isList(item.path) ? item.path.slice(TASKS_FOLDER.length + 1, -3) : HERE;
  const [list, setList] = useState(now);
  const [status, setNewStatus] = useState(item.status);
  const [busy, setBusy] = useState(false);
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
      const next = status === item.status ? written : finishedOn(written, status);
      // Only what was changed is written: a task keeps the way it was written by hand.
      const isChanged = status !== item.status || JSON.stringify(task) !== JSON.stringify(item.task);
      if (isChanged) await changeTask(ws, item, () => next, status);
      if (list !== now) await moveToList(ws, isChanged ? { ...item, text: writeTask(next) } : item, list);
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
        <div className="task-edit-fields">
          <div>
            Status
            <Select aria-label="Status" value={status} options={STATUSES} onChange={setNewStatus} />
          </div>
          <label>
            Day
            <input type="date" value={task.due ?? ""} onChange={(e) => setTask((t) => withDue(t, e.target.value || null))} />
          </label>
          <label>
            Time
            <input type="time" value={task.time ?? ""} disabled={!task.due} onChange={(e) => set({ time: e.target.value || null })} />
          </label>
          <div>
            Priority
            <Select aria-label="Priority" value={task.priority ?? "none"} options={PRIORITIES} onChange={(p) => set({ priority: priorityOf(p) })} />
          </div>
          <div>
            List
            <Select
              aria-label="List"
              value={list}
              options={[...(now === HERE ? [{ value: HERE, label: stem(item.path), note: "The note it is in" }] : []), ...lists.map((l) => ({ value: l, label: l }))]}
              onChange={setList}
            />
          </div>
        </div>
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
          <button type="button" className="mod-warning" disabled={busy} onClick={() => void deleteTask(ws, item, run)}>
            Delete
          </button>
        </div>
      </form>
    </Modal>
  );
}

export const openTask = (ws: Pick<Workspace, "openFile">, item: Pick<TaskItem, "path" | "index">, newLeaf = false) => ws.openFile(item.path, { newLeaf, to: { task: item.index } });

export async function deleteTask(ws: Workspace, item: TaskItem, run: (work: () => Promise<unknown>) => Promise<void>) {
  const sure = await ws.askConfirm("Delete task", `Delete "${plain(item.task.body)}" and what is below it in "${stem(item.path)}"?`, "Delete");
  if (sure) await run(() => removeTask(ws, item));
}
