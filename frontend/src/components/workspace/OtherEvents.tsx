"use client";

// How events of other calendars look in the small calendar. They are shown only; Quanta does not change them.

import { ExternalLink } from "@/components/ui/appIcons";
import type { OtherCalendar } from "@/lib/api";
import { colorOf, type EventOnDay, linkOf, whenOf } from "@/lib/calendar/events";

interface Shown {
  on: EventOnDay;
  calendars: OtherCalendar[] | null;
}

const calendarOf = ({ on, calendars }: Shown) => calendars?.find((c) => c.id === on.event.calendar);

const keyOf = ({ event: e }: EventOnDay, at: number) => `${e.calendar} ${e.id ?? ""} ${e.start} ${e.title} ${at}`;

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
