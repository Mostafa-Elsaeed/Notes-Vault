"use client";

// The hours of one day or of a week, with the tasks and events at their time. What has none is above them.

import { useEffect, useRef } from "react";
import type { OtherCalendar } from "@/lib/api";
import type { EventOnDay } from "@/lib/calendar/events";
import { besideEachOther, DAY, type Part, partOfEvent, partOfTime } from "@/lib/calendar/hours";
import { showTime } from "@/lib/clock";
import { isoDay, pad } from "@/lib/days";
import { idOf, type TaskItem } from "@/lib/tasks/vault";
import { type Moving, TaskEvent } from "./CalendarParts";
import { useNow } from "./hooks";
import { eventCards } from "./OtherEvents";

const HOURS = Array.from({ length: 24 }, (_, h) => `${pad(h)}:00`);
/** Where something can be put: every half hour. */
const SLOTS = HOURS.flatMap((time) => [time, time.replace(":00", ":30")]);
/** The hour at the top at first, on days other than today. */
const MORNING = 8;

interface TaskHoursProps extends Moving {
  days: Date[];
  items: Map<string, TaskItem[]>;
  events: Map<string, EventOnDay[]>;
  calendars: OtherCalendar[] | null;
  /** Where a task is being written. */
  spot: { day: string; time?: string } | null;
  /** @param time Undefined for the whole day. */
  onAdd: (day: string, time?: string) => void;
  onDay: (date: Date) => void;
}

interface Block extends Part {
  key: string;
  card: React.ReactNode;
}

/** "3 PM", or "15" */
const hourName = (hour: number) => new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" });
const share = (minutes: number) => `${(minutes / DAY) * 100}%`;

export function TaskHours({ days, items, events, calendars, spot, onAdd, onDay, ...moving }: TaskHoursProps) {
  const now = useNow();
  const today = isoDay(now);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const hours = el?.querySelector<HTMLElement>(".hours-times");
    if (!el || !hours) return;
    const here = el.querySelector<HTMLElement>(".hours-day.is-today");
    const first = here ? Math.max(new Date().getHours() - 1, 0) : MORNING;
    el.scrollTop = (hours.offsetHeight / HOURS.length) * first;
    // On a phone, a week is wider than the screen.
    if (here) el.scrollLeft = here.offsetLeft - hours.offsetWidth;
  }, []);

  const columns = days.map((date) => {
    const day = isoDay(date);
    const whole: React.ReactNode[] = [];
    const blocks: Block[] = [];
    const add = (part: Part | null, key: string, card: React.ReactNode) => (part ? blocks.push({ ...part, key, card }) : whole.push(card));
    const others = events.get(day) ?? [];
    eventCards(others, { calendars, day, drag: moving.drag }).forEach((card, i) => add(partOfEvent(others[i].event, day), `event ${card.key}`, card));
    for (const item of items.get(day) ?? []) {
      const id = idOf(item.path, item.index);
      add(item.task.time ? partOfTime(item.task.time) : null, id, <TaskEvent key={id} item={item} {...moving} />);
    }
    return { date, day, whole, blocks: besideEachOther(blocks), state: day === today ? " is-today" : "" };
  });

  return (
    <div ref={box} className={`hours${days.length > 1 ? " is-week" : ""}`} data-scroll="both" style={{ "--days": days.length } as React.CSSProperties}>
      <div className="hours-head">
        <span className="hours-corner">Whole day</span>
        {columns.map(({ date, day, whole, state }) => (
          <div key={day} className={`hours-whole${state}${spot?.day === day && !spot.time ? " is-chosen" : ""}`} data-drop={`${day}T`} onClick={() => onAdd(day)}>
            <button
              className="hours-name"
              title={days.length > 1 ? "Show this day" : "New task"}
              aria-label={date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
              onClick={(e) => days.length > 1 && (e.stopPropagation(), onDay(date))}
            >
              {date.toLocaleDateString(undefined, { weekday: "short" })} <b>{date.getDate()}</b>
            </button>
            <div className="hours-cards">{whole}</div>
          </div>
        ))}
      </div>
      <div className="hours-body">
        <div className="hours-times" aria-hidden="true">
          {HOURS.map((time, h) => (
            <time key={time}>{h > 0 && hourName(h)}</time>
          ))}
        </div>
        {columns.map(({ day, blocks, state }) => (
          <div key={day} className={`hours-day${state}`}>
            {SLOTS.map((time) => (
              <div key={time} className={`hours-slot${spot?.day === day && spot.time === time ? " is-chosen" : ""}`} data-drop={`${day}T${time}`} title={`New task at ${showTime(time)}`} onClick={() => onAdd(day, time)} />
            ))}
            {blocks.map(({ key, from, to, lane, of, card }) => (
              <div key={key} className="hours-block" style={{ top: share(from), height: share(to - from), insetInlineStart: `${(lane / of) * 100}%`, width: `${100 / of}%` }}>
                {card}
              </div>
            ))}
            {day === today && <i className="hours-now" style={{ top: share(now.getHours() * 60 + now.getMinutes()) }} />}
          </div>
        ))}
      </div>
    </div>
  );
}
