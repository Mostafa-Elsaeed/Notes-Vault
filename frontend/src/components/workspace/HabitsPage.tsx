"use client";

// The habits: today with one tap, the last days, and how it went.

import { Check, ChevronRight, Flame, Minus, MoreVertical, Plus, Timer, Trophy } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useWidth } from "@/components/ui/useWidth";
import { addDays, dayLabel, firstWeekday, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { HABIT_LIST, habitDays, habitLabel, isHabit, isWaiting, lastWeeks, newHabit, repeatOn } from "@/lib/tasks/habits";
import { parseQuick } from "@/lib/tasks/quick";
import { isByClock, isDayOf } from "@/lib/tasks/repeat";
import { addAsNote, idOf, setHabitDay, type TaskItem } from "@/lib/tasks/vault";
import { RepeatSelect } from "./RepeatSelect";
import type { TaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const IDEAS = ["Drink water", "Read", "Walk", "Go to bed on time"];
/** The width of a week in the picture, with its gap. */
const WEEK_WIDTH = 17;
const MOST_WEEKS = 53;

const shortDay = (day: Date) => day.toLocaleDateString(undefined, { weekday: "narrow" });
const longDay = (day: Date) => day.toLocaleDateString(undefined, { weekday: "long" });
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What comes back every few minutes is there again while the page is open. */
function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function HabitsPage({ items, actions }: { items: TaskItem[]; actions: TaskActions }) {
  const habits = useMemo(() => items.filter(isHabit).sort((a, b) => a.title.localeCompare(b.title)), [items]);
  const { vault } = useWorkspace();
  useMinute();
  const today = isoDay(new Date());
  const rows = habits.map((item) => ({ item, days: habitDays(vault.cachedRead(item.path) ?? "", item.task.repeat!) }));
  const forToday = rows.filter(({ item, days }) => days.done.has(today) || isWaiting(item) || item.task.due === today);
  const later = rows.filter((row) => !forToday.includes(row));
  const done = forToday.filter(({ days }) => days.done.has(today)).length;
  return (
    <>
      <HabitAdd isFirst={habits.length === 0} />
      {forToday.length > 0 && (
        <div className="habits-today">
          <progress value={done} max={forToday.length} aria-label="Done today" />
          <span>{done === forToday.length ? "All done today" : `${done} of ${forToday.length} done today`}</span>
        </div>
      )}
      <HabitGroup title="Today" rows={forToday} actions={actions} />
      <HabitGroup title="Other days" rows={later} actions={actions} />
    </>
  );
}

interface Row {
  item: TaskItem;
  days: ReturnType<typeof habitDays>;
}

function HabitGroup({ title, rows, actions }: { title: string; rows: Row[]; actions: TaskActions }) {
  if (!rows.length) return null;
  return (
    <section className="habit-group" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {rows.map((row) => (
          <Habit key={idOf(row.item.path, row.item.index)} {...row} actions={actions} />
        ))}
      </ul>
    </section>
  );
}

function Habit({ item, days, actions }: Row & { actions: TaskActions }) {
  const ws = useWorkspace();
  const focusOn = useFeature("focus");
  const [isOpen, setOpen] = useState(false);
  const now = new Date();
  const today = isoDay(now);
  const { repeat: rule, time, due } = item.task;
  const repeat = rule!;
  /** Often a day: each tap is once more. */
  const byClock = isByClock(repeat);
  const times = days.counts.get(today) ?? 0;
  const isDone = times > 0 && !(byClock && isWaiting(item, now));
  const set = (day: string, done: boolean) => void actions.run(item, () => setHabitDay(ws, item, day, done));
  return (
    <li className={`habit${isDone ? " is-done" : ""}`} onContextMenu={(e) => actions.menu(item, e)}>
      <div className="habit-row">
        <button className="habit-check" aria-pressed={isDone} aria-label={`${item.title}: ${byClock ? "done once more" : "done today"}`} title={byClock ? "Done once more" : undefined} disabled={actions.isBusy(item)} onClick={() => set(today, byClock || !isDone)}>
          {byClock && times ? <b>{times}</b> : <Check size={22} />}
        </button>
        <div className="habit-text">
          <button className="task-title" dir="auto" onClick={() => actions.open(item)}>
            {item.title}
          </button>
          <span>
            {habitLabel(repeat)}
            {time && (byClock ? `, ${isWaiting(item, now) ? "since" : "next"} ${due === today ? "" : `${dayLabel(due!, now)} `}${time}` : `, ${time}`)}
          </span>
        </div>
        <div className="habit-days" role="group" aria-label={`Last days of ${item.title}`}>
          {Array.from({ length: 6 }, (_, i) => addDays(now, i - 6)).map((date) => {
            const day = isoDay(date);
            const wasDone = days.done.has(day);
            return (
              <button
                key={day}
                aria-pressed={wasDone}
                className={isDayOf(repeat, date) ? "" : "is-free"}
                aria-label={`${longDay(date)}, ${dayLabel(day)}`}
                title={`${dayLabel(day)}: ${wasDone ? "done" : "not done"}`}
                disabled={actions.isBusy(item)}
                onClick={() => set(day, !wasDone)}
              >
                {shortDay(date)}
              </button>
            );
          })}
          {byClock && times > 0 && (
            <button className="habit-less" aria-label={`${item.title}: once less today`} title="Once less today" disabled={actions.isBusy(item)} onClick={() => set(today, false)}>
              <Minus size={16} />
            </button>
          )}
        </div>
        <span className={`habit-streak${days.streak ? " is-on" : ""}`} title={`${count(days.streak, "time")} in a row`} aria-label={`${count(days.streak, "time")} in a row`}>
          <Flame size={16} />
          {days.streak}
        </span>
        <button className="clickable-icon" aria-expanded={isOpen} aria-label={`How it went: ${item.title}`} title="How it went" onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={18} className={isOpen ? "is-open" : ""} />
        </button>
        <button className="clickable-icon" aria-label={`More for ${item.title}`} onClick={(e) => actions.menu(item, e)}>
          <MoreVertical size={16} />
        </button>
      </div>
      {isOpen && <HabitHistory title={item.title} repeat={repeat} days={days} spent={focusOn ? item.task.spent : undefined} />}
    </li>
  );
}

/** A square for each day, with a column for each week. */
function HabitHistory({ title, repeat, days, spent }: { title: string; repeat: string; days: Row["days"]; spent?: string }) {
  const [measure, width] = useWidth();
  const now = new Date();
  const today = isoDay(now);
  const weeks = Math.min(MOST_WEEKS, Math.max(1, Math.floor(width / WEEK_WIDTH)));
  const month = today.slice(0, 8);
  const all = [...days.counts];
  const sum = (some: typeof all) => some.reduce((n, [, times]) => n + times, 0);
  return (
    <div className="habit-history">
      <p>
        <span>
          <Flame size={14} /> {count(days.streak, "time")} in a row
        </span>
        <span>
          <Trophy size={14} /> Best: {days.best}
        </span>
        <span>
          <Check size={14} /> {sum(all.filter(([day]) => day.startsWith(month)))} this month, {sum(all)} in all
        </span>
        {spent && (
          <span>
            <Timer size={14} /> {spent} spent
          </span>
        )}
      </p>
      <div ref={measure} className="habit-weeks" role="img" aria-label={`${title}: done on ${count(days.done.size, "day")}`}>
        {width > 0 &&
          lastWeeks(weeks, firstWeekday(navigator.language), now).map((date) => {
            const day = isoDay(date);
            const look = days.done.has(day) ? "is-done" : day > today ? "is-later" : isDayOf(repeat, date) ? "" : "is-free";
            return <i key={day} className={look} title={`${dayLabel(day)}${days.done.has(day) ? ": done" : ""}`} />;
          })}
      </div>
    </div>
  );
}

function HabitAdd({ isFirst }: { isFirst: boolean }) {
  const ws = useWorkspace();
  const [text, setText] = useState("");
  const [weekdays, setWeekdays] = useState(EVERY_DAY);
  /** Null for the days of the week. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [time, setTime] = useState("");
  // Any week, from the first day of one.
  const week = lastWeeks(1, firstWeekday(navigator.language));
  /** What is written counts more than what is chosen. */
  const isSaid = parseQuick(text).repeat !== null;
  const habit = newHabit(text, chosen ?? repeatOn(weekdays), time || null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!habit) return;
    // At once, so that the next one can be written.
    setText("");
    setTime("");
    setWeekdays(EVERY_DAY);
    setChosen(null);
    try {
      await addAsNote(ws, HABIT_LIST, habit);
    } catch (error) {
      ws.notice((error as Error).message);
      setText((t) => t || text);
    }
  };
  return (
    <>
      {isFirst && <p className="tasks-empty">What do you want to do every day, or on some days of the week?</p>}
      <form className="habit-add" onSubmit={(e) => void add(e)}>
        <div className="task-add-row">
          <input type="text" dir="auto" aria-label="New habit" placeholder="New habit, such as Read, Run every monday at 7am or Drink water every 45 minutes" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="mod-cta" disabled={!habit}>
            <Plus size={16} /> Add
          </button>
        </div>
        {isFirst && !text && (
          <div className="habit-ideas">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className="task-chip" onClick={() => setText(idea)}>
                {idea}
              </button>
            ))}
          </div>
        )}
        {text.trim() && (
          <div className="habit-when">
            {!isSaid && <RepeatSelect value={chosen} none="On days of the week" onChange={setChosen} />}
            {!chosen && !isSaid && (
              <div className="habit-days" role="group" aria-label="On these days">
                {week.map((date) => {
                  const d = date.getDay();
                  return (
                    <button key={d} type="button" aria-pressed={weekdays.includes(d)} aria-label={longDay(date)} title={longDay(date)} onClick={() => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]))}>
                      {shortDay(date)}
                    </button>
                  );
                })}
              </div>
            )}
            <label>
              {habit && isByClock(habit.repeat!) ? "Starting at" : "Remind me at"} <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <span>{habit ? `${habitLabel(habit.repeat!)}${habit.time ? `, ${habit.time}` : ""}` : "Choose a day."}</span>
          </div>
        )}
      </form>
    </>
  );
}
