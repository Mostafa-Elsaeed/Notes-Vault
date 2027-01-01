"use client";

// What every way to look at the habits shows of each: whether it is done today, how often in a row, and when it is there.

import { Check, Flame } from "@/components/ui/appIcons";
import { showTime } from "@/lib/clock";
import { dayLabel, isoDay } from "@/lib/days";
import { type HabitDays, habitLabel, isDoneToday, isWaiting } from "@/lib/tasks/habits";
import { isByClock } from "@/lib/tasks/repeat";
import { setHabitDay, type TaskItem } from "@/lib/tasks/vault";
import type { TaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

export interface HabitRow {
  item: TaskItem;
  repeat: string;
  days: HabitDays;
}

export const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Ticking today. What comes back on the same day counts once more with each tap. */
export function useToday({ item, repeat, days }: HabitRow, actions: TaskActions) {
  const ws = useWorkspace();
  const today = isoDay(new Date());
  const byClock = isByClock(repeat);
  const times = days.counts.get(today) ?? 0;
  const isDone = isDoneToday(item, days);
  const set = (day: string, done: boolean) => void actions.run(item, () => setHabitDay(ws, item, day, done));
  return { byClock, times, isDone, set, tick: () => set(today, byClock || !isDone), less: () => set(today, false) };
}

/** One tap for today. */
export function TodayCheck({ row, actions, className = "" }: { row: HabitRow; actions: TaskActions; className?: string }) {
  const { byClock, times, isDone, tick } = useToday(row, actions);
  const { item } = row;
  return (
    <button className={`habit-check ${className}`} aria-pressed={isDone} aria-label={`${item.title}: ${byClock ? "done once more" : "done today"}`} title={byClock ? "Done once more" : isDone ? "Done today" : "Check in today"} disabled={actions.isBusy(item)} onClick={(e) => (e.stopPropagation(), tick())}>
      {byClock && times ? <b>{times}</b> : <Check size={18} />}
    </button>
  );
}

export function Streak({ days: { streak } }: { days: HabitDays }) {
  const said = `${count(streak, "time")} in a row`;
  return (
    <span className={`habit-streak${streak ? " is-on" : ""}`} title={said} role="img" aria-label={said}>
      <Flame size={16} />
      {streak}
    </span>
  );
}

/** "Every day · 07:00", or since when it waits. */
export function whenOf({ item, repeat }: HabitRow): string {
  const { time, due } = item.task;
  const now = new Date();
  const since = () => `${isWaiting(item, now) ? "since" : "next"} ${due === isoDay(now) ? "" : `${dayLabel(due!, now)} `}${showTime(time!)}`;
  return [habitLabel(repeat), time && (isByClock(repeat) ? since() : showTime(time))].filter(Boolean).join(" · ");
}
