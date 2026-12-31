"use client";

// The habits as a list, on a board by the time of the day, and in a month. The table with the last days is in HabitTable.tsx.

import { MoreVertical } from "@/components/ui/appIcons";
import { useState } from "react";
import { MonthBar, MonthDays } from "@/components/ui/Month";
import { isoDay } from "@/lib/days";
import { ANY_TIME, levelOf, scoreOf, timeOf, TIMES } from "@/lib/tasks/habitPlaces";
import { habitList, INBOX, listName } from "@/lib/tasks/lists";
import { idOf } from "@/lib/tasks/vault";
import { Dot } from "./Dot";
import { type HabitRow, Streak, TodayCheck, whenOf } from "./HabitToday";
import { ListMark, type LookOf } from "./TaskList";
import type { TaskActions } from "./useTaskActions";

interface HabitsShown {
  rows: HabitRow[];
  actions: TaskActions;
  lookOf: LookOf;
  /** The one that is open beside the page. */
  chosen?: string;
}

const COLUMNS = [
  { id: TIMES[0].id, name: TIMES[0].name, colour: "orange" },
  { id: TIMES[1].id, name: TIMES[1].name, colour: "blue" },
  { id: TIMES[2].id, name: TIMES[2].name, colour: "purple" },
  { id: ANY_TIME, name: "Any time", colour: "green" },
];

export function HabitRows({ rows, actions, lookOf, chosen }: HabitsShown) {
  return (
    <ul className="habit-list">
      {rows.map((row) => {
        const { item, days } = row;
        const id = idOf(item.path, item.index);
        const list = item.list !== null && item.list !== habitList(INBOX) ? item.list : null;
        return (
          <li key={id} className={`task-row${chosen === id ? " is-chosen" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
            <TodayCheck row={row} actions={actions} />
            <button className="task-title" onClick={() => actions.open(item)}>
              <span dir="auto">{item.title}</span>
              <small>{whenOf(row)}</small>
            </button>
            <span className="task-marks">
              <Streak days={days} />
              {list && (
                <span className="task-from">
                  <ListMark look={lookOf(list)} size={13} />
                  {listName(list)}
                </span>
              )}
            </span>
            <button className="clickable-icon" aria-label={`More for ${item.title}`} title="More" onClick={(e) => actions.menu(item, e)}>
              <MoreVertical size={16} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function HabitBoard({ rows, actions, chosen }: HabitsShown) {
  return (
    <div className="task-board is-habits">
      {COLUMNS.map(({ id, name, colour }) => {
        const here = rows.filter(({ item, repeat }) => timeOf(item.task.time, repeat) === id);
        return (
          <section key={id} className="task-column" aria-label={name}>
            <header>
              <Dot colour={colour} />
              <h2>{name}</h2>
              <span className="tree-item-flair">{here.length}</span>
            </header>
            <div className="task-column-cards">
              {here.map((row) => {
                const { item } = row;
                const key = idOf(item.path, item.index);
                return (
                  <div
                    key={key}
                    className={`task-card${chosen === key ? " is-chosen" : ""}`}
                    role="group"
                    tabIndex={0}
                    aria-label={item.title}
                    onClick={() => actions.open(item)}
                    onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && actions.open(item)}
                    onContextMenu={(e) => actions.menu(item, e)}
                  >
                    <div className="task-card-head">
                      <span className="task-card-title" dir="auto">
                        {item.title}
                      </span>
                      <TodayCheck row={row} actions={actions} />
                    </div>
                    <div className="habit-card-foot">
                      <small>{whenOf(row)}</small>
                      <Streak days={row.days} />
                    </div>
                  </div>
                );
              })}
              {!here.length && <p className="task-column-empty">Nothing here</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** How much was done on each day. */
export function HabitCalendar({ rows }: { rows: HabitRow[] }) {
  const [month, setMonth] = useState(() => new Date());
  const today = isoDay(new Date());
  return (
    <section className="habit-calendar" aria-label="Done on each day">
      <MonthBar shown={month} onShow={setMonth} onToday={() => setMonth(new Date())} />
      <div className="habit-calendar-days">
        <MonthDays shown={month}>
          {({ date, day, state }) => {
            const score = scoreOf(rows, date);
            const share = score.of && day <= today ? `${Math.round((score.done / score.of) * 100)}%` : null;
            const label = date.toLocaleDateString(undefined, { day: "numeric", month: "long" });
            return (
              <div className={`habit-calendar-day${state}`} title={share ? `${score.done} of ${score.of} done` : undefined}>
                <span aria-label={label}>{date.getDate()}</span>
                {share && (
                  <small>
                    <i className={`is-${levelOf(score)}`} aria-hidden="true" />
                    {share}
                  </small>
                )}
              </div>
            );
          }}
        </MonthDays>
      </div>
    </section>
  );
}
