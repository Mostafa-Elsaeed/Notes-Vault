"use client";

// One task: as a row of a list, as a card on the board, and the marks that both have.

import { Bell, Check, ChevronRight, FileText, Flag, MoreVertical, Repeat, Timer } from "@/components/ui/appIcons";
import { useState } from "react";
import { showTime } from "@/lib/clock";
import { dayLabel, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { inBox, isOwnStatus, type Status } from "@/lib/tasks/lines";
import { repeatLabel } from "@/lib/tasks/repeat";
import { lookOfStatus } from "@/lib/tasks/statuses";
import { remindLabel } from "@/lib/tasks/suggest";
import { idOf, isWhole, type TaskItem, placeOf } from "@/lib/tasks/vault";
import { useImported } from "@/lib/calendar/imported";
import { Dot } from "./Dot";
import { Chip, FromAccount } from "./TaskChips";
import { openTask } from "./TaskDialogs";
import { ListMark, type LookOf } from "./TaskList";
import type { TaskActions } from "./useTaskActions";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

export interface TaskShown {
  actions: TaskActions;
  parts: Map<string, TaskItem[]>;
  onTag: (tag: string) => void;
  /** The one that is open beside the list. */
  chosen?: string;
  lookOf: LookOf;
  /** All are in the same note, whose name does not have to be there each time. */
  inOneNote: boolean;
  /** The place of a task says its status already. */
  hasStatusPlace?: boolean;
}

function TaskBox({ item, actions }: { item: TaskItem; actions: TaskActions }) {
  return (
    <input
      type="checkbox"
      className={`task-list-item-checkbox${!item.done && inBox(item.status) === "doing" ? " is-doing" : ""}`}
      aria-label={`Done: ${item.title}`}
      checked={item.done}
      disabled={actions.isBusy(item)}
      onClick={(e) => e.stopPropagation()}
      onChange={() => actions.tick(item)}
    />
  );
}

function StatusChip({ status }: { status: Status }) {
  const { label, colour } = lookOfStatus(status, useStatuses());
  return <Chip icon={<Dot colour={colour} />}>{label}</Chip>;
}

function MoreButton({ item, actions }: { item: TaskItem; actions: TaskActions }) {
  return (
    <button className="clickable-icon" aria-label={`More for ${item.title}`} onClick={(e) => actions.menu(item, e)}>
      <MoreVertical size={16} />
    </button>
  );
}

function TaskMarks({ item, onTag, inOneNote, hasStatusPlace, lookOf }: Pick<TaskShown, "onTag" | "inOneNote" | "hasStatusPlace" | "lookOf"> & { item: TaskItem }) {
  const ws = useWorkspace();
  const focusOn = useFeature("focus");
  const from = useImported(ws.vault.id);
  const account = isWhole(item) ? from(item.path) : null;
  const { due, time, priority, remind, repeat, spent } = item.task;
  return (
    <span className="task-marks">
      {account && <FromAccount provider={account} />}
      {!hasStatusPlace && isOwnStatus(item.status) && <StatusChip status={item.status} />}
      {priority && !item.done && <Flag size={14} className={`task-flag is-${priority}`} role="img" aria-label={`${priority} priority`} />}
      {due && (
        <Chip className={!item.done && due < isoDay(new Date()) ? "is-late" : ""}>
          {dayLabel(due)}
          {time && ` ${showTime(time)}`}
          {remind !== null && !item.done && <Bell size={12} role="img" aria-label={`Reminder: ${remindLabel(remind, !!time)}`} />}
          {repeat && <Repeat size={12} role="img" aria-label={repeatLabel(repeat)} />}
        </Chip>
      )}
      {spent && focusOn && (
        <Chip icon={<Timer size={12} role="img" aria-label="Time spent" />}>{spent}</Chip>
      )}
      {[...new Set(item.tags)].map((tag) => (
        <button key={tag} className="task-chip" onClick={(e) => (e.stopPropagation(), onTag(tag))}>
          #{tag}
        </button>
      ))}
      {!inOneNote && (isWhole(item) || item.parent === null) && (
        <button className="task-from" aria-label={`Open ${item.path}`} title={`Open ${item.path}`} onClick={(e) => (e.stopPropagation(), openTask(ws, item, e.ctrlKey || e.metaKey))}>
          {item.list === null ? <FileText size={14} /> : <ListMark look={lookOf(item.list)} size={13} />}
          {placeOf(item)}
        </button>
      )}
    </span>
  );
}

const doneOf = (parts: TaskItem[]) => `${parts.filter((p) => p.done).length}/${parts.length}`;

/** A day on which a task that repeats was done. It is open again since then: a press opens it, and there is nothing to tick. */
export function DoneAgainRow({ item, actions, chosen }: Pick<TaskShown, "actions" | "chosen"> & { item: TaskItem }) {
  return (
    <li>
      <div className={`task-row is-done${chosen === idOf(item.path, item.index) ? " is-chosen" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
        <Check size={18} className="task-done-again" role="img" aria-label="Done" />
        <button className="task-title" dir="auto" onClick={() => actions.open(item)}>
          {item.title}
        </button>
        <span className="task-marks">
          <Chip icon={<Repeat size={12} />}>{repeatLabel(item.task.repeat!)}</Chip>
        </span>
        <MoreButton item={item} actions={actions} />
      </div>
    </li>
  );
}

export function TaskRow({ item, ...shown }: TaskShown & { item: TaskItem }) {
  const { actions, parts } = shown;
  const id = idOf(item.path, item.index);
  const below = parts.get(id) ?? [];
  const [isOpen, setOpen] = useState(false);
  return (
    <li>
      <div className={`task-row${item.done ? " is-done" : ""}${shown.chosen === id ? " is-chosen" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
        <TaskBox item={item} actions={actions} />
        <button className="task-title" dir="auto" onClick={() => actions.open(item)}>
          {item.title}
        </button>
        {below.length > 0 && (
          <button className="task-count" aria-expanded={isOpen} aria-label={`Parts of ${item.title}: ${doneOf(below)} done`} title="Show its parts" onClick={() => setOpen((o) => !o)}>
            {doneOf(below)}
            <ChevronRight size={14} />
          </button>
        )}
        <TaskMarks item={item} {...shown} />
        <MoreButton item={item} actions={actions} />
      </div>
      {isOpen && below.length > 0 && (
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
      className={`task-card${item.done ? " is-done" : ""}${actions.isBusy(item) ? " is-moving" : ""}${item.task.priority && !item.done ? ` is-${item.task.priority}` : ""}${shown.chosen === id ? " is-chosen" : ""}`}
      role="group"
      tabIndex={0}
      aria-label={item.title}
      onClick={() => actions.open(item)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && actions.open(item)}
      onPointerDown={(e) => drag(e, id)}
      onContextMenu={(e) => actions.menu(item, e)}
    >
      <div className="task-card-head">
        <TaskBox item={item} actions={actions} />
        <span className="task-card-title" dir="auto">
          {item.title}
        </span>
        {below.length > 0 && <span className="task-count">{doneOf(below)}</span>}
        <MoreButton item={item} actions={actions} />
      </div>
      <TaskMarks item={item} {...shown} />
    </div>
  );
}
