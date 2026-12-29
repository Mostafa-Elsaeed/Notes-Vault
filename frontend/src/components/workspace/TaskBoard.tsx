"use client";

import { Plus } from "lucide-react";
import { useSome } from "@/components/ui/useSome";
import { type Column, moveToColumn, type Preset } from "@/lib/tasks/board";
import { backAgain } from "@/lib/tasks/finish";
import { idOf, type TaskItem } from "@/lib/tasks/vault";
import { Dot, ListMark } from "./TaskList";
import { type Drag, TaskCard, type TaskShown } from "./TaskParts";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

const DOTS: Record<string, string> = { doing: "blue", done: "green", high: "red", medium: "orange", low: "blue", first: "red", plan: "orange", quick: "blue" };

/** The tasks in columns. Moving a card to another one changes the task. */
export function TaskBoard({ items, columns, isMatrix, onAdd, ...shown }: TaskShown & { items: TaskItem[]; columns: Column[]; isMatrix?: boolean; onAdd: (preset: Preset) => void }) {
  const ws = useWorkspace();
  const drag = useCardDrag((id, target) => {
    const item = items.find((i) => idOf(i.path, i.index) === id);
    const column = columns.find((c) => c.id === target);
    if (item && column && !column.items.includes(item)) {
      void shown.actions.run(item, async () => {
        await moveToColumn(ws, item, column);
        const back = column.preset?.status && backAgain(item, column.preset.status);
        if (back) ws.notice(back);
      });
    }
  });
  return (
    <div className={`task-board${isMatrix ? " is-matrix" : ""}`} data-scroll="x">
      {columns.map((column) => (
        <section key={column.id} className="task-column" data-drop={column.preset ? column.id : undefined} aria-label={column.name}>
          <header>
            {column.preset?.list ? <ListMark look={shown.lookOf(column.preset.list)} /> : <Dot colour={DOTS[column.id] ?? "none"} />}
            <h2 dir="auto">{column.name}</h2>
            {column.hint && <span className="task-column-hint">{column.hint}</span>}
            <span className="tree-item-flair">{column.items.length}</span>
            {column.preset && column.id !== "done" && (
              <button className="clickable-icon" aria-label={`New task in ${column.name}`} title="New task" onClick={() => onAdd(column.preset!)}>
                <Plus size={16} />
              </button>
            )}
          </header>
          <Cards column={column} drag={drag} {...shown} inOneNote={shown.inOneNote || !!column.preset?.list} />
        </section>
      ))}
    </div>
  );
}

function Cards({ column, drag, ...shown }: TaskShown & { column: Column; drag: Drag }) {
  const { some, more } = useSome(column.items, 50);
  return (
    <div className="task-column-cards" data-scroll="y">
      {some.map((item) => (
        <TaskCard key={idOf(item.path, item.index)} item={item} drag={drag} {...shown} />
      ))}
      {more}
      {!column.items.length && <p className="task-column-empty">{column.preset ? "Move a task here" : ""}</p>}
    </div>
  );
}
