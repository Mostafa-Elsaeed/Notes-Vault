"use client";

// What the month and the hours of the tasks' calendar share: a task as a card, and those without a day.

import { useSome } from "@/components/ui/useSome";
import { showTime } from "@/lib/clock";
import { isoDay } from "@/lib/days";
import { idOf, type TaskItem } from "@/lib/tasks/vault";
import type { Drag, TaskShown } from "./TaskParts";

export const stateOf = ({ done, task }: TaskItem) => (done ? "is-done" : task.due && task.due < isoDay(new Date()) ? "is-late" : task.priority ? `is-${task.priority}` : "");

export type Moving = Pick<TaskShown, "actions"> & { drag: Drag };

export function TaskEvent({ item, drag, actions }: Moving & { item: TaskItem }) {
  const id = idOf(item.path, item.index);
  return (
    <div
      className={`task-event ${stateOf(item)}${actions.isBusy(item) ? " is-moving" : ""}`}
      role="button"
      tabIndex={0}
      title={item.title}
      onClick={(e) => (e.stopPropagation(), actions.open(item))}
      onKeyDown={(e) => e.key === "Enter" && actions.open(item)}
      onPointerDown={(e) => drag(e, id)}
      onContextMenu={(e) => actions.menu(item, e)}
    >
      {item.task.time && <time>{showTime(item.task.time)}</time>} <span dir="auto">{item.title}</span>
    </div>
  );
}

export function Undated({ items, ...moving }: Moving & { items: TaskItem[] }) {
  const { some, more } = useSome(items, 50);
  return (
    <aside className="task-undated" data-drop="" aria-label="No day">
      <h2>
        No day <span className="tree-item-flair">{items.length}</span>
      </h2>
      <p>{items.length ? "Move a task to a day." : "Every task has a day."}</p>
      {some.map((item) => (
        <TaskEvent key={idOf(item.path, item.index)} item={item} {...moving} />
      ))}
      {more}
    </aside>
  );
}
