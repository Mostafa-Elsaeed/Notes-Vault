"use client";

import { MoreHorizontal, Plus } from "@/components/ui/appIcons";
import { useSome } from "@/components/ui/useSome";
import { type Column, moveToColumn, type Preset } from "@/lib/tasks/board";
import { backAgain } from "@/lib/tasks/finish";
import { idOf, type TaskItem } from "@/lib/tasks/vault";
import { type StatusEditing, useStatusEditor } from "./StatusEditor";
import { Dot } from "./Dot";
import { ListMark } from "./TaskList";
import { type Drag, TaskCard, type TaskShown } from "./TaskParts";
import { useAddHere } from "./useAddHere";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

const DOTS: Record<string, string> = { high: "red", medium: "orange", low: "blue", first: "red", plan: "orange", quick: "blue" };

interface BoardProps extends TaskShown {
  items: TaskItem[];
  columns: Column[];
  isMatrix?: boolean;
  /** What a new task gets in every column. */
  preset: Preset;
}

/** The board by status, whose columns are the statuses of the vault. */
export function StatusBoard(props: BoardProps) {
  const editing = useStatusEditor(props.columns);
  return <TaskBoard {...props} hasStatusPlace editing={editing} />;
}

/** The tasks in columns. Moving a card to another one changes the task. */
export function TaskBoard({ items, columns, isMatrix, preset, editing, ...shown }: BoardProps & { editing?: StatusEditing }) {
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
        <BoardColumn key={column.id} column={column} preset={preset} drag={drag} editing={editing} {...shown} />
      ))}
      {editing && (
        <section className="task-column is-new" aria-label="New status">
          {editing.status === null ? (
            editing.editor
          ) : (
            <button onClick={editing.add}>
              <Plus size={16} /> Add a status
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function BoardColumn({ column, preset, editing, ...shown }: TaskShown & { column: Column; preset: Preset; drag: Drag; editing?: StatusEditing }) {
  const { ask, field } = useAddHere({ ...preset, ...column.preset });
  return (
    <section className="task-column" data-drop={column.preset ? column.id : undefined} data-kind={editing && "status"} aria-label={column.name}>
      {editing?.status === column.id ? (
        editing.editor
      ) : (
        <header data-kind={editing && "status"} title={editing && "Drag to arrange"} onPointerDown={editing && ((e) => editing.drag(e, column.id))}>
          {column.preset?.list ? <ListMark look={shown.lookOf(column.preset.list)} /> : <Dot colour={column.colour ?? DOTS[column.id] ?? "none"} />}
          <h2 dir="auto">{column.name}</h2>
          {column.hint && <span className="task-column-hint">{column.hint}</span>}
          <span className="tree-item-flair">{column.items.length}</span>
          {column.preset && column.id !== "done" && (
            <button className="clickable-icon" aria-label={`New task in ${column.name}`} title="New task" onClick={ask}>
              <Plus size={16} />
            </button>
          )}
          {editing && (
            <button className="clickable-icon" aria-label={`More for ${column.name}`} title="More" onClick={(e) => editing.menu(column, e)}>
              <MoreHorizontal size={16} />
            </button>
          )}
        </header>
      )}
      {field}
      <Cards column={column} hint={column.preset && !field ? "Move a task here" : ""} {...shown} inOneNote={shown.inOneNote || !!column.preset?.list} />
    </section>
  );
}

/** @param hint What is said when there are none. */
function Cards({ column, hint, drag, ...shown }: TaskShown & { column: Column; hint: string; drag: Drag }) {
  const { some, more } = useSome(column.items, 50);
  return (
    <div className="task-column-cards" data-scroll="y">
      {some.map((item) => (
        <TaskCard key={idOf(item.path, item.index)} item={item} drag={drag} {...shown} />
      ))}
      {more}
      {!column.items.length && <p className="task-column-empty">{hint}</p>}
    </div>
  );
}
