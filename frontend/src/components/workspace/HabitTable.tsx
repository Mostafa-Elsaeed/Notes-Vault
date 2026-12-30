"use client";

// The habits with the last seven days, how each went, and how the last month was.

import { Check, CircleCheck, Flame, Minus, MoreVertical, Pencil, Timer } from "@/components/ui/appIcons";
import { useState } from "react";
import { useWidth } from "@/components/ui/useWidth";
import { addDays, dayLabel, firstWeekday, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { askForFocus } from "@/lib/focus/store";
import { levelOf, scoreOf } from "@/lib/tasks/habitPlaces";
import { type HabitDays, habitLabel, isWaiting, lastWeeks } from "@/lib/tasks/habits";
import { detailsOf } from "@/lib/tasks/note";
import { isByClock, isDayOf } from "@/lib/tasks/repeat";
import { idOf, setHabitDay, type TaskItem } from "@/lib/tasks/vault";
import { longDay } from "./HabitForm";
import { Dot } from "./Dot";
import { type LookOf } from "./TaskList";
import type { TaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

export interface HabitRow {
  item: TaskItem;
  repeat: string;
  days: HabitDays;
}

/** The width of a week in the picture, with its gap. */
const WEEK_WIDTH = 17;
const MOST_WEEKS = 53;
const MONTH = 30;
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const last = (n: number) => Array.from({ length: n }, (_, i) => addDays(new Date(), i - n + 1));

/** Ticking today. What comes back on the same day counts once more with each tap. */
function useToday({ item, repeat, days }: HabitRow, actions: TaskActions) {
  const ws = useWorkspace();
  const today = isoDay(new Date());
  const byClock = isByClock(repeat);
  const times = days.counts.get(today) ?? 0;
  const isDone = times > 0 && !(byClock && isWaiting(item));
  const set = (day: string, done: boolean) => void actions.run(item, () => setHabitDay(ws, item, day, done));
  return { byClock, times, isDone, set, tick: () => set(today, byClock || !isDone), less: () => set(today, false) };
}

interface HabitTableProps {
  rows: HabitRow[];
  actions: TaskActions;
  lookOf: LookOf;
  /** Which one is open beside the page. */
  chosen?: string;
  /** A habit opens there, and not below its line. */
  hasPane: boolean;
}

export function HabitTable({ rows, ...rest }: HabitTableProps) {
  const today = isoDay(new Date());
  return (
    <section className="habit-table" aria-label="The last seven days">
      <div className="habit-row habit-head" aria-hidden="true">
        <span className="habit-text">Habit</span>
        <div className="habit-days">
          {last(7).map((date) => (
            <span key={isoDay(date)} className={isoDay(date) === today ? "is-today" : ""}>
              {date.toLocaleDateString(undefined, { weekday: "short" })}
              <b>{date.getDate()}</b>
            </span>
          ))}
        </div>
        <span className="habit-streak">Streak</span>
      </div>
      <ul>
        {rows.map((row) => (
          <Habit key={idOf(row.item.path, row.item.index)} row={row} {...rest} />
        ))}
      </ul>
    </section>
  );
}

function Habit({ row, actions, lookOf, chosen, hasPane }: Omit<HabitTableProps, "rows"> & { row: HabitRow }) {
  const { item, repeat, days } = row;
  const [isOpen, setOpen] = useState(false);
  const { byClock, times, isDone, set, tick, less } = useToday(row, actions);
  const now = new Date();
  const today = isoDay(now);
  const { time, due } = item.task;
  const when = time && (byClock ? `${isWaiting(item, now) ? "since" : "next"} ${due === today ? "" : `${dayLabel(due!, now)} `}${time}` : time);
  const isShown = isOpen && !hasPane;
  return (
    <li className={`habit${isDone ? " is-done" : ""}${hasPane && chosen === idOf(item.path, item.index) ? " is-chosen" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
      <div className="habit-row">
        <button className="habit-text" aria-expanded={hasPane ? undefined : isShown} title="How it went" onClick={() => (hasPane ? actions.open(item) : setOpen((o) => !o))}>
          <Dot colour={item.tags.length ? lookOf(item.tags[0]).colour : "none"} />
          <span>
            <b dir="auto">{item.title}</b>
            <small>{[habitLabel(repeat), when, ...item.tags].filter(Boolean).join(" · ")}</small>
          </span>
        </button>
        <div className="habit-days" role="group" aria-label={`Last days of ${item.title}`}>
          {last(7).map((date) => {
            const day = isoDay(date);
            const isFree = isDayOf(repeat, date) ? "" : " is-free";
            if (day === today)
              return (
                <button key={day} className={`habit-check${isFree}`} aria-pressed={isDone} aria-label={`${item.title}: ${byClock ? "done once more" : "done today"}`} title={byClock ? "Done once more" : isDone ? "Done today" : "Check in today"} disabled={actions.isBusy(item)} onClick={tick}>
                  {byClock && times ? <b>{times}</b> : <Check size={18} />}
                </button>
              );
            const wasDone = days.done.has(day);
            return (
              <button key={day} className={isFree} aria-pressed={wasDone} aria-label={`${longDay(date)}, ${dayLabel(day)}`} title={`${dayLabel(day)}: ${wasDone ? "done" : "not done"}`} disabled={actions.isBusy(item)} onClick={() => set(day, !wasDone)}>
                <Check size={16} />
              </button>
            );
          })}
        </div>
        <span className={`habit-streak${days.streak ? " is-on" : ""}`} title={`${count(days.streak, "time")} in a row`} role="img" aria-label={`${count(days.streak, "time")} in a row`}>
          <Flame size={16} />
          {days.streak}
        </span>
        {byClock && times > 0 && (
          <button className="clickable-icon habit-less" aria-label={`${item.title}: once less today`} title="Once less today" disabled={actions.isBusy(item)} onClick={less}>
            <Minus size={16} />
          </button>
        )}
        <button className="clickable-icon habit-more" aria-label={`More for ${item.title}`} title="More" onClick={(e) => actions.menu(item, e)}>
          <MoreVertical size={16} />
        </button>
      </div>
      {isShown && <HabitSummary row={row} actions={actions} inRow />}
    </li>
  );
}

/** How a habit went, with a square for each day. @param inRow Below its line, where it also has its note and its buttons. */
export function HabitSummary({ row, actions, inRow }: { row: HabitRow; actions: TaskActions; inRow?: boolean }) {
  const { item, repeat, days } = row;
  const { vault } = useWorkspace();
  const focusOn = useFeature("focus");
  const [measure, width] = useWidth();
  const { byClock, isDone, tick } = useToday(row, actions);
  const now = new Date();
  const today = isoDay(now);
  const weeks = Math.min(MOST_WEEKS, Math.max(1, Math.floor(width / WEEK_WIDTH)));
  const all = [...days.counts.values()].reduce((n, times) => n + times, 0);
  const cue = inRow && detailsOf(vault.cachedRead(item.path) ?? "");
  const card = (name: string, value: number | string, look = "") => (
    <div className={look}>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
  return (
    <div className="habit-summary">
      <dl>
        {card("Streak", days.streak, "is-streak")}
        {card("Best", days.best)}
        {card("Total", all, "is-total")}
        {focusOn && item.task.spent && card("Time", item.task.spent)}
      </dl>
      <div ref={measure} className="habit-weeks" role="img" aria-label={`${item.title}: done on ${count(days.done.size, "day")}`}>
        {width > 0 &&
          lastWeeks(weeks, firstWeekday(navigator.language), now).map((date) => {
            const day = isoDay(date);
            const look = days.done.has(day) ? "is-done" : day > today ? "is-later" : isDayOf(repeat, date) ? "" : "is-free";
            return <i key={day} className={look} title={`${dayLabel(day)}${days.done.has(day) ? ": done" : ""}`} />;
          })}
      </div>
      {cue && (
        <p className="habit-cue" dir="auto">
          {cue}
        </p>
      )}
      <div className="habit-buttons">
        <button className={isDone ? "" : "mod-cta"} disabled={actions.isBusy(item)} onClick={tick}>
          <CircleCheck size={16} /> {isDone && !byClock ? "Completed today" : byClock ? "Once more" : "Check in today"}
        </button>
        {inRow && (
          <>
            <button onClick={() => actions.open(item)}>
              <Pencil size={16} /> Change
            </button>
            {focusOn && (
              <button onClick={() => askForFocus(item)}>
                <Timer size={16} /> Focus
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The last 30 days of all habits that are shown: the more was done, the stronger the colour. */
export function HabitMonth({ rows }: { rows: HabitRow[] }) {
  const scores = last(MONTH).map((date) => ({ date, score: scoreOf(rows, date) }));
  const done = scores.reduce((n, { score }) => n + score.done, 0);
  const all = scores.reduce((n, { score }) => n + score.of, 0);
  if (!all) return null;
  const share = `${Math.round((done / all) * 100)}%`;
  return (
    <section className="habit-month" aria-label="Consistency">
      <header>
        <h2>Consistency</h2>
        <span>
          Last {MONTH} days: <b>{share}</b>
        </span>
        <span className="habit-legend" aria-hidden="true">
          Less <i /> <i className="is-1" /> <i className="is-2" /> <i className="is-3" /> More
        </span>
      </header>
      <div role="img" aria-label={`${share} of the last ${MONTH} days done`}>
        {scores.map(({ date, score }) => (
          <i key={isoDay(date)} className={`is-${levelOf(score)}`} title={`${dayLabel(isoDay(date))}: ${score.of ? `${score.done} of ${score.of} done` : "nothing to do"}`}>
            {date.getDate()}
          </i>
        ))}
      </div>
    </section>
  );
}
