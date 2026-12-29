"use client";

// One task: as a row of a list, as a card on the board, and the marks that both have.

import { Bell, FileText, Flag, ListChecks, MoreVertical } from "lucide-react";
import { dayLabel, isoDay } from "@/lib/days";
import { remindLabel } from "@/lib/tasks/suggest";
import { idOf, isWhole, type TaskItem } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { Chip } from "./TaskAdd";
import { editTask, openTask } from "./TaskDialogs";
import type { TaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

export interface TaskShown {
  actions: TaskActions;
  parts: Map<string, TaskItem[]>;
  /** Shows only the tasks with these words. */
  onFilter: (words: string) => void;
  /** All are in the same note, whose name does not have to be there each time. */
  inOneNote: boolean;
}

function TaskBox({ item, actions }: { item: TaskItem; actions: TaskActions }) {
  return (
    <input
      type="checkbox"
      className={`task-list-item-checkbox${item.status === "doing" ? " is-doing" : ""}`}
      aria-label={`Done: ${item.title}`}
      checked={item.done}
      disabled={actions.isBusy(item)}
      onClick={(e) => e.stopPropagation()}
      onChange={() => actions.tick(item)}
    />
  );
}

function MoreButton({ item, actions }: { item: TaskItem; actions: TaskActions }) {
  return (
    <button className="clickable-icon" aria-label={`More for ${item.title}`} onClick={(e) => actions.menu(item, e)}>
      <MoreVertical size={16} />
    </button>
  );
}

function TaskMarks({ item, onFilter, inOneNote, done }: Pick<TaskShown, "onFilter" | "inOneNote"> & { item: TaskItem; done?: string }) {
  const ws = useWorkspace();
  const { due, time, priority, remind } = item.task;
  return (
    <span className="task-marks">
      {priority && !item.done && <Flag size={14} className={`task-flag is-${priority}`} role="img" aria-label={`${priority} priority`} />}
      {due && (
        <Chip className={!item.done && due < isoDay(new Date()) ? "is-late" : ""}>
          {dayLabel(due)}
          {time && ` ${time}`}
          {remind !== null && !item.done && <Bell size={12} role="img" aria-label={`Reminder: ${remindLabel(remind, !!time)}`} />}
        </Chip>
      )}
      {done && <Chip icon={<ListChecks size={14} />}>{done}</Chip>}
      {[...new Set(item.tags)].map((tag) => (
        <button key={tag} className="task-chip" onClick={(e) => (e.stopPropagation(), onFilter(`#${tag}`))}>
          #{tag}
        </button>
      ))}
      {(isWhole(item) || (!inOneNote && item.parent === null)) && (
        <button className="task-from" aria-label={`Open ${item.path}`} title={`Open ${item.path}`} onClick={(e) => (e.stopPropagation(), openTask(ws, item, e.ctrlKey || e.metaKey))}>
          {isWhole(item) && <FileText size={14} />}
          {!inOneNote && (isWhole(item) ? item.list : stem(item.path))}
        </button>
      )}
    </span>
  );
}

export function TaskRow({ item, ...shown }: TaskShown & { item: TaskItem }) {
  const { actions, parts } = shown;
  const below = parts.get(idOf(item.path, item.index)) ?? [];
  return (
    <li>
      <div className={`task-row${item.done ? " is-done" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
        <TaskBox item={item} actions={actions} />
        <button className="task-title" dir="auto" onClick={() => editTask(item)}>
          {item.title}
        </button>
        <TaskMarks item={item} {...shown} />
        <MoreButton item={item} actions={actions} />
      </div>
      {below.length > 0 && (
        <ul>
          {below.map((part) => (
            <TaskRow key={idOf(part.path, part.index)} item={part} {...shown} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** What starts moving a card: see useCardDrag. */
export type Drag = (e: React.PointerEvent<HTMLElement>, id: string) => void;

export function TaskCard({ item, drag, ...shown }: TaskShown & { item: TaskItem; drag: Drag }) {
  const { actions, parts } = shown;
  const id = idOf(item.path, item.index);
  const below = parts.get(id) ?? [];
  return (
    <div
      className={`task-card${item.done ? " is-done" : ""}${actions.isBusy(item) ? " is-moving" : ""}${item.task.priority && !item.done ? ` is-${item.task.priority}` : ""}`}
      role="group"
      tabIndex={0}
      aria-label={item.title}
      onClick={() => editTask(item)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && editTask(item)}
      onPointerDown={(e) => drag(e, id)}
      onContextMenu={(e) => actions.menu(item, e)}
    >
      <div className="task-card-head">
        <TaskBox item={item} actions={actions} />
        <span className="task-card-title" dir="auto">
          {item.title}
        </span>
        <MoreButton item={item} actions={actions} />
      </div>
      <TaskMarks item={item} {...shown} done={below.length ? `${below.filter((p) => p.done).length}/${below.length}` : undefined} />
    </div>
  );
}
