"use client";

// How events of other calendars look, in the small calendar and in the one of the tasks.

import { ExternalLink } from "@/components/ui/appIcons";
import { showTime } from "@/lib/clock";
import type { OtherCalendar } from "@/lib/api";
import { type EventOnDay, linkOf, whenOf } from "@/lib/calendar/events";

interface Shown {
  on: EventOnDay;
  calendars: OtherCalendar[] | null;
}

const calendarOf = ({ on, calendars }: Shown) => calendars?.find((c) => c.id === on.event.calendar);
export const colorOf = (calendar?: Pick<OtherCalendar, "color">) => `var(--color-${calendar?.color ?? "blue"})`;

const keyOf = ({ event: e }: EventOnDay, at: number) => `${e.calendar} ${e.start} ${e.title} ${at}`;

/** A line of a list, with everything about it. */
function EventLine({ on, calendars }: Shown) {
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
      {link && <ExternalLink size={14} />}
    </>
  );
  return link ? (
    <a className="calendar-entry" href={link} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <div className="calendar-entry is-event">{content}</div>
  );
}

export const EventLines = ({ list, calendars }: { list: EventOnDay[]; calendars: OtherCalendar[] | null }) => list.map((on, i) => <EventLine key={keyOf(on, i)} on={on} calendars={calendars} />);

/** In a day of a month. A press does nothing: these cannot be changed here. */
function EventCard({ on, calendars }: Shown) {
  const calendar = calendarOf({ on, calendars });
  const { event, time } = on;
  const title = [event.title, whenOf(event), event.place, calendar?.name].filter(Boolean).join("\n");
  return (
    <div className="task-event is-other" title={title} style={{ "--task-mark": colorOf(calendar) } as React.CSSProperties} onClick={(e) => e.stopPropagation()}>
      {time && <time>{showTime(time)}</time>} <span dir="auto">{event.title}</span>
    </div>
  );
}

export const eventCards = (list: EventOnDay[], calendars: OtherCalendar[] | null) => list.map((on, i) => <EventCard key={keyOf(on, i)} on={on} calendars={calendars} />);
