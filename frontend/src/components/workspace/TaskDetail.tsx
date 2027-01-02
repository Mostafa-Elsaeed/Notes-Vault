"use client";

// A task beside the list. There is no button to save: what is changed is written after a moment, and when the field is left.

import { FilePlus, FileText, Flag, MoreHorizontal, Plus, Timer, Trash2, X } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFeature } from "@/lib/features";
import { useImported } from "@/lib/calendar/imported";
import { askForFocus } from "@/lib/focus/store";
import { PRIORITIES } from "@/lib/tasks/board";
import { TaskDraft } from "@/lib/tasks/draft";
import { isHabitList } from "@/lib/tasks/lists";
import { sentenceOfTask } from "@/lib/tasks/sentence";
import { isWhole, type TaskItem, placeOf } from "@/lib/tasks/vault";
import { Chip, FromAccount } from "./TaskChips";
import { deleteTask, openTask } from "./TaskDialogs";
import { DoneButton, HERE, TaskFields } from "./TaskFields";
import { ListMark, type LookOf } from "./TaskList";
import { TaskSays } from "./TaskSays";
import type { TaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

/** Longer than giving a note another name takes. */
const GONE_MS = 2000;

interface TaskDetailProps {
  /** Always the same task: another one gets a new pane. */
  item: TaskItem;
  /** It is in no note now: deleted, or on its way to another name. */
  isGone: boolean;
  parts: TaskItem[];
  lookOf: LookOf;
  actions: TaskActions;
  /** Below its text. It has its own button for what is done. */
  extra?: ReactNode;
  onMoved: (item: TaskItem | null) => void;
  onClose: () => void;
}

export function TaskDetail({ item, isGone, parts, lookOf, actions, extra, onMoved, onClose }: TaskDetailProps) {
  const ws = useWorkspace();
  const focusOn = useFeature("focus");
  const from = useImported(ws.vault.id);
  const account = isWhole(item) ? from(item.path) : null;
  const [draft] = useState(() => new TaskDraft(ws, item, (error) => ws.notice(error.message), onMoved));
  const edits = useSyncExternalStore(draft.subscribe, draft.getEdits, draft.getEdits);
  /** What is in the field with the details while it is written in. */
  const [typed, setTyped] = useState<string | null>(null);
  const [newPart, setNewPart] = useState("");
  // What was typed last is written when the pane goes away, too.
  useEffect(() => () => void draft.save(), [draft]);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    if (!isGone) return;
    const timer = setTimeout(() => latest.current(), GONE_MS);
    return () => clearTimeout(timer);
  }, [isGone]);
  const task = { ...item.task, ...edits.task };
  const status = edits.status ?? item.status;

  return (
    <aside className="task-detail" aria-label="Task" onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())} onBlur={() => Object.keys(draft.getEdits()).length > 0 && void draft.save()}>
      <header>
        <button className="task-from" title={`Open ${item.path}`} onClick={() => openTask(ws, item)}>
          {item.list === null ? <FileText size={14} /> : <ListMark look={lookOf(item.list)} size={13} />}
          {placeOf(item)}
        </button>
        <span />
        {account && <FromAccount provider={account} />}
        {task.priority && (
          <Chip icon={<Flag size={14} />} className={`is-${task.priority}`}>
            {PRIORITIES.find((p) => p.value === task.priority)?.label}
          </Chip>
        )}
        <button className="clickable-icon" aria-label="Open note" title="Open note" onClick={() => openTask(ws, item)}>
          <FileText size={18} />
        </button>
        <button className="clickable-icon" aria-label="Close the task" title="Close (Escape)" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <textarea
        className="task-detail-text"
        dir="auto"
        aria-label="Text"
        rows={1}
        value={task.body}
        // The name of the note follows, so it is only written when the text is ready.
        onChange={(e) => draft.change({ task: { body: e.target.value.replace(/\n/g, " ") } }, "left")}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />
      {extra}
      <TaskSays>{sentenceOfTask({ ...task, title: task.body, status, list: item.list, isHabit: isHabitList(item.list) })}</TaskSays>
      {isWhole(item) ? (
        <label className="task-detail-notes">
          Description
          <textarea
            dir="auto"
            aria-label="Description"
            placeholder="Write a description, notes or links…"
            value={typed ?? draft.details()}
            onFocus={() => {
              draft.startDetails();
              setTyped(draft.details());
            }}
            onChange={(e) => {
              setTyped(e.target.value);
              draft.setDetails(e.target.value);
            }}
            onBlur={() => {
              draft.endDetails();
              setTyped(null);
            }}
          />
        </label>
      ) : (
        <button className="task-detail-note" title="Gives it a note of its own" onClick={() => void draft.makeNote()}>
          <FilePlus size={16} /> Add a description
        </button>
      )}
      <TaskFields
        item={item}
        task={task}
        status={status}
        list={item.list ?? HERE}
        onTask={(t) => draft.change({ task: t }, "due" in t || "time" in t ? "later" : "now")}
        onStatus={(s) => draft.change({ status: s }, "now")}
        onList={(l) => void draft.moveTo(l)}
      />
      <h3>
        Subtasks {parts.length > 0 && <span className="tree-item-flair">{`${parts.filter((p) => p.done).length}/${parts.length}`}</span>}
      </h3>
      <ul className="task-detail-parts">
        {parts.map((part) => (
          <li key={part.index} className={part.done ? "is-done" : ""}>
            <label dir="auto">
              <input type="checkbox" className="task-list-item-checkbox" checked={part.done} disabled={actions.isBusy(part)} onChange={() => actions.tick(part)} />
              {part.title}
            </label>
          </li>
        ))}
      </ul>
      <form
        className="task-detail-add"
        onSubmit={(e) => {
          e.preventDefault();
          const text = newPart.replace(/\s+/g, " ").trim();
          if (!text) return;
          setNewPart("");
          void draft.addPart(text);
        }}
      >
        <Plus size={16} />
        <input dir="auto" aria-label="New subtask" placeholder="Add a subtask" enterKeyHint="done" value={newPart} onChange={(e) => setNewPart(e.target.value)} />
      </form>
      <footer>
        {!extra && <DoneButton status={status} onStatus={(s) => draft.change({ status: s }, "now")} />}
        {focusOn && status !== "done" && (
          <button title="Work on it for a chosen time" onClick={() => void draft.save().then(() => askForFocus(item))}>
            <Timer size={16} /> {task.spent ? `Focus (${task.spent})` : "Focus"}
          </button>
        )}
        <span />
        <button className="clickable-icon" aria-label="Delete this task" title="Delete" onClick={() => void deleteTask(ws, item, (work) => actions.run(item, work))}>
          <Trash2 size={18} />
        </button>
        <button className="clickable-icon" aria-label="More for this task" title="More" onClick={(e) => actions.menu(item, e)}>
          <MoreHorizontal size={18} />
        </button>
      </footer>
    </aside>
  );
}
