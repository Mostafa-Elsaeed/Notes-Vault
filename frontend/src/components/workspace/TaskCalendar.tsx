"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { MonthBar, MonthDays } from "@/components/ui/Month";
import { useSome } from "@/components/ui/useSome";
import { dateOf, isoDay } from "@/lib/days";
import { useScreen } from "@/lib/screen";
import type { Preset } from "@/lib/tasks/board";
import { byDay, idOf, type TaskItem } from "@/lib/tasks/vault";
import { editTask } from "./TaskDialogs";
import { type Drag, TaskRow, type TaskShown } from "./TaskParts";
import { useCardDrag } from "./useCardDrag";

/** So many fit on a day before it is opened. */
const MOST = 4;
const DOTS = 3;

/** The tasks of a month on their days. Moving one to another day changes its date. */
export function TaskCalendar({ items, onAdd, ...shown }: TaskShown & { items: TaskItem[]; onAdd: (preset: Preset) => void }) {
  const [month, setMonth] = useState(() => new Date());
  const [chosen, setChosen] = useState(() => isoDay(new Date()));
  const isPhone = useScreen() === "phone";
  const { actions } = shown;
  const days = Map.groupBy(items.filter((i) => i.task.due).sort((a, b) => Number(a.done) - Number(b.done) || byDay(a, b)), (i) => i.task.due!);
  const undated = items.filter((i) => !i.task.due && !i.done).sort(byDay);
  const drag = useCardDrag((id, day) => {
    const item = items.find((i) => idOf(i.path, i.index) === id);
    if (item && (item.task.due ?? "") !== day) actions.setDay(item, day || null);
  });
  const show = (date: Date) => (setMonth(date), setChosen(isoDay(date)));
  const bar = <MonthBar shown={month} onShow={setMonth} onToday={() => show(new Date())} />;

  if (isPhone) {
    const here = days.get(chosen) ?? [];
    const rows = (list: TaskItem[]) => <ul>{list.map((item) => <TaskRow key={idOf(item.path, item.index)} item={item} {...shown} />)}</ul>;
    return (
      <div className="task-calendar is-small">
        {bar}
        <div className="task-days">
          <MonthDays shown={month}>
            {({ date, day, state }) => {
              const list = days.get(day) ?? [];
              return (
                <button
                  className={`task-day${state}${day === chosen ? " is-chosen" : ""}`}
                  aria-pressed={day === chosen}
                  aria-label={`${date.toLocaleDateString(undefined, { day: "numeric", month: "long" })}, ${list.length} ${list.length === 1 ? "task" : "tasks"}`}
                  onClick={() => setChosen(day)}
                >
                  <span className="task-day-number">{date.getDate()}</span>
                  <span className="task-day-dots">
                    {list.slice(0, DOTS).map((i) => (
                      <i key={idOf(i.path, i.index)} className={stateOf(i)} />
                    ))}
                  </span>
                </button>
              );
            }}
          </MonthDays>
        </div>
        <section className="task-group" aria-label="On this day">
          <h2 className="task-day-title">
            {dateOf(chosen).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
            <button onClick={() => onAdd({ day: chosen })}>
              <Plus size={16} /> Add
            </button>
          </h2>
          {here.length ? rows(here) : <p className="tasks-empty">Nothing on this day.</p>}
        </section>
        {undated.length > 0 && (
          <section className="task-group" aria-label="No day">
            <h2 className="task-day-title">No day</h2>
            {rows(undated.slice(0, 50))}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="task-calendar">
      <div className="task-month">
        {bar}
        <div className="task-days">
          <MonthDays shown={month}>
            {({ date, day, state }) => (
              <Day date={date} day={day} state={state} items={days.get(day) ?? []} drag={drag} actions={actions} onAdd={() => onAdd({ day })} />
            )}
          </MonthDays>
        </div>
      </div>
      <Undated items={undated} drag={drag} actions={actions} />
    </div>
  );
}

const stateOf = ({ done, task }: TaskItem) => (done ? "is-done" : task.due && task.due < isoDay(new Date()) ? "is-late" : task.priority ? `is-${task.priority}` : "");

type Moving = Pick<TaskShown, "actions"> & { drag: Drag };

function Event({ item, drag, actions }: Moving & { item: TaskItem }) {
  const id = idOf(item.path, item.index);
  return (
    <div
      className={`task-event ${stateOf(item)}${actions.isBusy(item) ? " is-moving" : ""}`}
      role="button"
      tabIndex={0}
      title={item.title}
      onClick={(e) => (e.stopPropagation(), editTask(item))}
      onKeyDown={(e) => e.key === "Enter" && editTask(item)}
      onPointerDown={(e) => drag(e, id)}
      onContextMenu={(e) => actions.menu(item, e)}
    >
      {item.task.time && <time>{item.task.time}</time>} <span dir="auto">{item.title}</span>
    </div>
  );
}

function Day({ date, day, state, items, onAdd, ...moving }: Moving & { date: Date; day: string; state: string; items: TaskItem[]; onAdd: () => void }) {
  const [open, setOpen] = useState(false);
  // A line that says "1 more" takes as much room as that one.
  const some = open || items.length <= MOST ? items : items.slice(0, MOST - 1);
  const name = date.toLocaleDateString(undefined, { day: "numeric", month: "long" });
  return (
    <div className={`task-day${state}`} data-drop={day} onClick={onAdd}>
      <button className="task-day-number" aria-label={`New task on ${name}`} title="New task">
        {date.getDate()}
      </button>
      {some.map((item) => (
        <Event key={idOf(item.path, item.index)} item={item} {...moving} />
      ))}
      {items.length > MOST && (
        <button className="task-day-more" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}>
          {open ? "Show less" : `${items.length - some.length} more`}
        </button>
      )}
    </div>
  );
}

function Undated({ items, ...moving }: Moving & { items: TaskItem[] }) {
  const { some, more } = useSome(items, 50);
  return (
    <aside className="task-undated" data-drop="" aria-label="No day">
      <h2>
        No day <span className="tree-item-flair">{items.length}</span>
      </h2>
      <p>{items.length ? "Move a task to a day." : "Every task has a day."}</p>
      {some.map((item) => (
        <Event key={idOf(item.path, item.index)} item={item} {...moving} />
      ))}
      {more}
    </aside>
  );
}
