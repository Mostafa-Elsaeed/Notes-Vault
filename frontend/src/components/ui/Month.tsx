"use client";

// What every calendar in the app has: the bar to go through the months, and the days of one.

import { ChevronLeft, ChevronRight } from "@/components/ui/appIcons";
import { Fragment, type ReactNode } from "react";
import { addMonths, firstWeekday, isoDay, monthDays } from "@/lib/days";

interface MonthBarProps {
  shown: Date;
  onShow: (month: Date) => void;
  onToday: () => void;
  /** Makes the name of the month a button. */
  onMonth?: { label: string; press: (e: React.MouseEvent) => void };
  /** More buttons at the end. */
  children?: ReactNode;
}

export function MonthBar({ shown, onShow, onToday, onMonth, children }: MonthBarProps) {
  const name = shown.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <div className="month-bar">
      <button className="clickable-icon" aria-label="Month before" onClick={() => onShow(addMonths(shown, -1))}>
        <ChevronLeft size={18} />
      </button>
      <h2 aria-live="polite">
        {onMonth ? (
          <button className="month-name" title={onMonth.label} onClick={onMonth.press}>
            {name}
          </button>
        ) : (
          name
        )}
      </h2>
      <button className="clickable-icon" aria-label="Next month" onClick={() => onShow(addMonths(shown, 1))}>
        <ChevronRight size={18} />
      </button>
      <button onClick={onToday}>Today</button>
      {children}
    </div>
  );
}

interface Day {
  date: Date;
  day: string;
  /** Whether it is in another month, and whether it is today. */
  state: string;
}

export function MonthDays({ shown, weeks, children }: { shown: Date; weeks?: number; children: (day: Day) => ReactNode }) {
  const today = isoDay(new Date());
  const dates = monthDays(shown.getFullYear(), shown.getMonth(), firstWeekday(navigator.language), weeks);
  return (
    <>
      {dates.slice(0, 7).map((d) => (
        <div key={d.getDay()} className="month-weekday">
          {d.toLocaleDateString(undefined, { weekday: "short" })}
        </div>
      ))}
      {dates.map((date) => {
        const day = isoDay(date);
        const state = `${date.getMonth() !== shown.getMonth() ? " is-outside" : ""}${day === today ? " is-today" : ""}`;
        return <Fragment key={day}>{children({ date, day, state })}</Fragment>;
      })}
    </>
  );
}
