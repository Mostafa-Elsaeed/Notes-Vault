"use client";

// How events of other calendars look, in the small calendar and in the one of the tasks. Those of connected accounts can be opened and moved.

import { ExternalLink } from "@/components/ui/appIcons";
import type { OtherCalendar } from "@/lib/api";
import { type CalendarEvent, colorOf, type EventOnDay, linkOf, whenOf } from "@/lib/calendar/events";
import { editEvent } from "./EventDialogs";
import type { Drag } from "./TaskParts";

interface Shown {
  on: EventOnDay;
  calendars: OtherCalendar[] | null;
}

const calendarOf = ({ on, calendars }: Shown) => calendars?.find((c) => c.id === on.event.calendar);

const keyOf = ({ event: e }: EventOnDay, at: number) => `${e.calendar} ${e.id ?? ""} ${e.start} ${e.title} ${at}`;

type Editing = { onEdit: (event: CalendarEvent) => void };

/** A line of a list, with everything about it. */
function EventLine({ on, calendars, onEdit }: Shown & Editing) {
  const { event } = on;
  const calendar = calendarOf({ on, calendars });
  const link = linkOf(event);
  const place = event.place && event.place !== link ? event.place : null;
  const content = (
    <>
      <i className="event-dot" style={{ background: colorOf(calendar) }} />
      <span dir="auto">
        {event.title}
        <small>{[whenOf(event), place, calendar?.name].filter(Boolean).join(" · ")}</small>
      </span>
      {link && !event.canChange && <ExternalLink size={14} />}
    </>
  );
  if (event.canChange)
    return (
      <button className="calendar-entry" title="Change" onClick={() => onEdit(event)}>
        {content}
      </button>
    );
  return link ? (
    <a className="calendar-entry" href={link} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <div className="calendar-entry is-event">{content}</div>
  );
}

export const EventLines = ({ list, ...shown }: { list: EventOnDay[]; calendars: OtherCalendar[] | null } & Editing) => list.map((on, i) => <EventLine key={keyOf(on, i)} on={on} {...shown} />);

/** What a card is called while it is moved. An event can be on several days. */
const cardId = (day: string, e: CalendarEvent) => ["event", day, e.calendar, e.id].join("\n");

export function eventOfCard(id: string, days: Map<string, EventOnDay[]>): { event: CalendarEvent; day: string } | null {
  const day = id.split("\n")[1];
  const found = days.get(day)?.find(({ event }) => cardId(day, event) === id);
  return found ? { event: found.event, day } : null;
}

interface OnDay {
  calendars: OtherCalendar[] | null;
  day: string;
  drag: Drag;
}

/** In a day of a month. A press does nothing on those that cannot be changed here. */
function EventCard({ on, calendars, day, drag }: { on: EventOnDay } & OnDay) {
  const calendar = calendarOf({ on, calendars });
  const { event, time } = on;
  const title = [event.title, whenOf(event), event.place, calendar?.name].filter(Boolean).join("\n");
  const editing = event.canChange && {
    role: "button",
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && editEvent(event),
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => drag(e, cardId(day, event)),
  };
  return (
    <div
      className={`task-event${event.canChange ? "" : " is-other"}`}
      title={title}
      style={{ "--task-mark": colorOf(calendar) } as React.CSSProperties}
      {...editing}
      onClick={(e) => {
        e.stopPropagation();
        if (event.canChange) editEvent(event);
      }}
    >
      {time && <time>{time}</time>} <span dir="auto">{event.title}</span>
    </div>
  );
}

export const eventCards = (list: EventOnDay[], day: OnDay) => list.map((on, i) => <EventCard key={keyOf(on, i)} on={on} {...day} />);
