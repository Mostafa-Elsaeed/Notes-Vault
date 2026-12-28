"use client";

// Writing a new task, on the page with all tasks or in a window from anywhere, and changing one.

import { CalendarDays, Flag, List, ListTodo, Tag, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Select } from "@/components/ui/Select";
import { dayLabel } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { createStore } from "@/lib/store";
import { plain, type Priority, tagsOf, type Task, withDue, writeTask } from "@/lib/tasks/format";
import { parseQuick } from "@/lib/tasks/quick";
import { addToList, changeTask, INBOX, isList, listNames, moveToList, removeTask, taskBlock, type TaskItem, TASKS_FOLDER } from "@/lib/tasks/vault";
import { key, stem, validateName } from "@/lib/vault/paths";
import { TASKS_TAB } from "@/lib/viewTab";
import { useVaultSnapshot } from "./hooks";
import { Modal } from "./ui";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

type Request = { kind: "add"; day?: string } | { kind: "edit"; item: TaskItem };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const askForTask = (day?: string) => dialog.set({ kind: "add", day });
export const editTask = (item: TaskItem) => dialog.set({ kind: "edit", item });
export const openTasks = (ws: Pick<Workspace, "openFile">) => ws.openFile(TASKS_TAB);

export const PRIORITIES: { value: NonNullable<Priority> | "none"; label: string }[] = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
  { value: "none", label: "None" },
];
const nameOf = (priority: Priority) => PRIORITIES.find((p) => p.value === (priority ?? "none"))!.label;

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
      <QuickAdd day={request.day} autoFocus onAdded={close} />
    </Modal>
  );
}

function useLists() {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the files of the vault
  return useMemo(() => listNames(vault), [vault, snapshot]);
}

/** @param day The day it is for when none is written. */
export function QuickAdd({ day, list: startList = INBOX, autoFocus, onAdded }: { day?: string; list?: string; autoFocus?: boolean; onAdded?: () => void }) {
  const ws = useWorkspace();
  const lists = useLists();
  const [input, setInput] = useState("");
  const [skipDate, setSkipDate] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quick = parseQuick(input, new Date(), skipDate);
  const written = quick.list && (lists.find((l) => key(l) === key(quick.list!)) ?? quick.list);
  const list = written || (chosen ?? startList);
  const due = quick.due ?? day ?? null;
  const tags = tagsOf(quick.title);

  const add = async () => {
    if (!quick.title || busy) return;
    const problem = list.split("/").map(validateName).find(Boolean);
    if (problem) return ws.notice(problem);
    setBusy(true);
    try {
      await addToList(ws, list, taskBlock({ body: quick.title, due, time: quick.time, priority: quick.priority }));
      setInput("");
      setSkipDate(false);
      ws.notice(`Added to ${list}${due ? ` (${dayLabel(due)})` : ""}.`);
      onAdded?.();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="task-add"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <div className="task-add-row">
        <input
          autoFocus={autoFocus}
          dir="auto"
          aria-label="New task"
          placeholder="Call Omar tomorrow 5pm !high #work"
          enterKeyHint="done"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (!e.target.value) setSkipDate(false);
          }}
        />
        <button type="submit" className="mod-cta" disabled={!quick.title || busy}>
          Add
        </button>
      </div>
      <div className="task-add-marks">
        <Select
          aria-label="List"
          value={list}
          options={(lists.includes(list) ? lists : [...lists, list]).map((l) => ({ value: l, label: l, icon: <List size={16} />, note: lists.includes(l) ? undefined : "New list" }))}
          onChange={setChosen}
          disabled={!!written}
        />
        {due && (
          <Chip icon={<CalendarDays size={14} />}>
            {dayLabel(due)}
            {quick.time && ` ${quick.time}`}
            {quick.due && (
              <button type="button" className="clickable-icon" aria-label="This is not a date" title="Not a date: leave it in the text" onClick={() => setSkipDate(true)}>
                <X size={12} />
              </button>
            )}
          </Chip>
        )}
        {quick.priority && (
          <Chip icon={<Flag size={14} />} className={`is-${quick.priority}`}>
            {nameOf(quick.priority)}
          </Chip>
        )}
        {tags.map((tag, i) => (
          <Chip key={i} icon={<Tag size={14} />}>
            {tag}
          </Chip>
        ))}
      </div>
    </form>
  );
}

export function Chip({ icon, className = "", children }: { icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <span className={`task-chip ${className}`}>
      {icon}
      {children}
    </span>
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
      const text = writeTask({ ...task, body: task.body.replace(/\s+/g, " ").trim() });
      // Only what was changed is written: a task keeps the way it was written by hand.
      const isChanged = JSON.stringify(task) !== JSON.stringify(item.task);
      if (isChanged) await changeTask(ws, item, () => ({ ...task, body: task.body.replace(/\s+/g, " ").trim() }));
      if (list !== now) await moveToList(ws, isChanged ? { ...item, text } : item, list);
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
            <Select aria-label="Priority" value={task.priority ?? "none"} options={PRIORITIES} onChange={(p) => set({ priority: p === "none" ? null : p })} />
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
