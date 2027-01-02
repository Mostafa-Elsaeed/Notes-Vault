"use client";

import { Plus } from "@/components/ui/appIcons";
import { useState } from "react";
import { MonthBar, MonthDays } from "@/components/ui/Month";
import { Segments } from "@/components/ui/Segments";
import { daysOf, type Span } from "@/lib/calendar/hours";
import { dateOf, firstWeekday, isoDay } from "@/lib/days";
import { useScreen } from "@/lib/screen";
import type { Preset } from "@/lib/tasks/board";
import { byDay, idOf, type TaskItem } from "@/lib/tasks/vault";
import { type Moving, stateOf, TaskEvent, Undated } from "./CalendarParts";
import { TaskHours } from "./TaskHours";
import { TaskRow, type TaskShown } from "./TaskParts";
import { useAddHere } from "./useAddHere";
import { useCardDrag } from "./useCardDrag";

/** So many fit on a day before it is opened. */
const MOST = 4;
const DOTS = 3;
const SPANS: { value: Span; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
];

interface TaskCalendarProps extends TaskShown {
  items: TaskItem[];
  /** What a new task gets on every day. */
  preset: Preset;
  span: Span;
  onSpan: (span: Span) => void;
}

/** The tasks on the days of a month, or on the hours of a week or a day. Moving one to another place changes its date and time. */
export function TaskCalendar({ items, preset, span, onSpan, ...shown }: TaskCalendarProps) {
  const [month, setMonth] = useState(() => new Date());
  /** Where a new task goes: a day, and in the hours also a time. */
  const [spot, setSpot] = useState<{ day: string; time?: string }>(() => ({ day: isoDay(new Date()) }));
  const chosen = spot.day;
  const setChosen = (day: string) => setSpot({ day });
  const { ask, field } = useAddHere({ ...preset, ...spot });
  const isPhone = useScreen() === "phone";
  const { actions } = shown;
  const days = Map.groupBy(items.filter((i) => i.task.due).sort((a, b) => Number(a.done) - Number(b.done) || byDay(a, b)), (i) => i.task.due!);
  const undated = items.filter((i) => !i.task.due && !i.done).sort(byDay);
  // "2026-12-31" in the month, "2026-12-31T14:30" at an hour, "2026-12-31T" for the whole day, and nothing for no day.
  const drag = useCardDrag((id, to) => {
    const [day, time] = to.split("T");
    const item = items.find((i) => idOf(i.path, i.index) === id);
    const isSame = item && (item.task.due ?? "") === day && (time === undefined || (item.task.time ?? "") === time);
    if (item && !isSame) actions.setDay(item, day || null, time === undefined ? undefined : time || null);
  });
  const show = (date: Date) => (setMonth(date), setChosen(isoDay(date)));
  const changeSpan = (next: Span) => {
    // On a phone, the month has a day that is chosen, which is the one to look at more closely.
    if (span === "month" && isPhone) setMonth(dateOf(chosen));
    else if (span !== "month") setChosen(isoDay(month));
    onSpan(next);
  };
  const bar = (
    <MonthBar shown={month} span={span} onShow={span === "month" ? setMonth : show} onToday={() => show(new Date())}>
      <Segments label="Show" value={span} options={SPANS} onChange={changeSpan} />
    </MonthBar>
  );

  if (span !== "month") {
    return (
      <div className={`task-calendar${isPhone ? " is-small" : ""}`}>
        <div className="task-month">
          {bar}
          {field}
          <TaskHours
            key={span}
            days={daysOf(month, span, firstWeekday(navigator.language))}
            items={days}
            spot={field ? spot : null}
            onAdd={(day, time) => (setSpot({ day, time }), ask())}
            onDay={(date) => (show(date), onSpan("day"))}
            drag={drag}
            actions={actions}
          />
        </div>
        {(!isPhone || undated.length > 0) && <Undated items={undated} drag={drag} actions={actions} />}
      </div>
    );
  }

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
            <button onClick={ask}>
              <Plus size={16} /> Add
            </button>
          </h2>
          {field}
          {here.length ? rows(here) : !field && <p className="tasks-empty">Nothing on this day.</p>}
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
              <Day date={date} day={day} state={state} items={days.get(day) ?? []} drag={drag} actions={actions} preset={preset} />
            )}
          </MonthDays>
        </div>
      </div>
      <Undated items={undated} drag={drag} actions={actions} />
    </div>
  );
}

interface DayProps extends Moving {
  date: Date;
  day: string;
  state: string;
  items: TaskItem[];
  preset: Preset;
}

function Day({ date, day, state, items, preset, ...moving }: DayProps) {
  const [open, setOpen] = useState(false);
  const { ask, field } = useAddHere({ ...preset, day });
  // A line that says "1 more" takes as much room as that one.
  const all = items.map((item) => <TaskEvent key={idOf(item.path, item.index)} item={item} {...moving} />);
  const some = open || all.length <= MOST ? all : all.slice(0, MOST - 1);
  const name = date.toLocaleDateString(undefined, { day: "numeric", month: "long" });
  return (
    <div className={`task-day${state}`} data-drop={day} onClick={ask}>
      <button className="task-day-number" aria-label={`New task on ${name}`} title="New task">
        {date.getDate()}
      </button>
      {field}
      {some}
      {all.length > MOST && (
        <button className="task-day-more" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}>
          {open ? "Show less" : `${all.length - some.length} more`}
        </button>
      )}
    </div>
  );
}
