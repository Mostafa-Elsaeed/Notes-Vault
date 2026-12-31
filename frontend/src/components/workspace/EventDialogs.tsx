"use client";

// Writing, changing, moving and deleting events of connected calendars: see lib/calendar/editing.ts.

import { useEffect, useState } from "react";
import { ExternalLink } from "@/components/ui/appIcons";
import { DayField } from "@/components/ui/DayPicker";
import { Select } from "@/components/ui/Select";
import { TimeField } from "@/components/ui/TimePicker";
import { api } from "@/lib/api";
import { changesOf, draftOf, type EventDraft, movedTo, newDraft, timesOf, withStart } from "@/lib/calendar/editing";
import { type CalendarEvent, colorOf, linkOf } from "@/lib/calendar/events";
import { changeEvent, useCalendars, useOwnCalendars } from "@/lib/calendar/feeds";
import { showTime } from "@/lib/clock";
import { dayLabel, isoDay } from "@/lib/days";
import { takeWantedCalendars } from "@/lib/opened";
import { createStore } from "@/lib/store";
import { Modal, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

type Request = { day: string } | { event: CalendarEvent };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const askForEvent = (day = isoDay(new Date())) => dialog.set({ day });
export const editEvent = (event: CalendarEvent) => dialog.set({ event });

export function EventDialogs() {
  const { openSettings } = useWorkspace();
  const request = dialog.use();
  // For the command, which has to know whether there are any.
  useCalendars();
  useEffect(() => {
    if (takeWantedCalendars()) openSettings("calendars");
  }, [openSettings]);
  if (!request) return null;
  return "event" in request ? <EventForm event={request.event} start={draftOf(request.event)} /> : <NewEvent day={request.day} />;
}

function NewEvent({ day }: { day: string }) {
  const own = useOwnCalendars();
  return own.length ? <EventForm start={newDraft(day, own[0].id)} /> : null;
}

/** For a card that was put on another day, or at another time. */
export function useMoveEvent() {
  const { notice, askConfirm } = useWorkspace();
  return async (event: CalendarEvent, days: number, time?: string) => {
    const times = movedTo(event, days, time);
    if (new Date(times.start).getTime() === new Date(event.start).getTime()) return;
    const day = `${dayLabel(event.allDay ? times.start : isoDay(new Date(times.start)))}${time && !event.allDay ? `, ${showTime(time)}` : ""}`;
    if (event.hasGuests && !(await askConfirm("Move event", `Move "${event.title}" to ${day}? Its guests get a message about it.`, "Move"))) return;
    const send = (to: typeof times) => changeEvent(() => api.calendars.changeEvent(event.calendar, event.id!, to), event, { ...event, ...to });
    const { start, end, allDay } = event;
    const failed = (error: Error) => notice(error.message);
    try {
      await send(times);
      notice(`"${event.title}" is on ${day} now.`, { label: "Undo", run: () => void send({ start, end, allDay }).catch(failed) });
    } catch (error) {
      failed(error as Error);
    }
  };
}

function EventForm({ event, start }: { event?: CalendarEvent; start: EventDraft }) {
  const { notice, askConfirm } = useWorkspace();
  const own = useOwnCalendars();
  const from = own.find((c) => c.id === event?.calendar)?.host;
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...change }));
  const times = timesOf(draft);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      close();
    } catch (error) {
      notice((error as Error).message);
      setBusy(false);
    }
  };
  const save = () => {
    if (!event) return run(() => changeEvent(() => api.calendars.addEvent(draft.calendar, { title: draft.title.trim(), place: draft.place.trim(), ...times })));
    const change = changesOf(event, draft);
    if (!Object.keys(change).length) return close();
    return run(() => changeEvent(() => api.calendars.changeEvent(event.calendar, event.id!, change)));
  };
  const remove = async () => {
    const more = `${event!.isRepeating ? " The others that repeat stay." : ""}${event!.hasGuests ? " Its guests get a message about it." : ""}`;
    if (await askConfirm("Delete event", `Delete "${event!.title}", also in the calendar it is from?${more}`, "Delete")) await run(() => changeEvent(() => api.calendars.deleteEvent(event!.calendar, event!.id!), event, null));
  };
  const notes = [event?.isRepeating && "It repeats. Only this one changes.", event?.hasGuests && "Its guests get a message when you change it."].filter(Boolean);
  const [page, call] = [event && linkOf({ ...event, place: null }), linkOf({ link: null, place: draft.place.trim() })];

  return (
    <Modal title={event ? "Event" : "New event"} onClose={close}>
      <form
        className="task-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.title.trim() && times && !busy) void save();
        }}
      >
        <input className="modal-input" dir="auto" aria-label="Title" placeholder="Title" autoFocus maxLength={500} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
        <div className="event-all-day">
          Whole day
          <Toggle label="Whole day" value={draft.allDay} onChange={(allDay) => set({ allDay })} />
        </div>
        <div className="task-edit-fields">
          <div>
            {draft.allDay ? "First day" : "Starts"}
            <DayField aria-label="First day" value={draft.day} onChange={(day) => day && setDraft((d) => withStart(d, { day }))} />
            {!draft.allDay && <TimeField aria-label="Starts at" value={draft.time} onChange={(time) => time && setDraft((d) => withStart(d, { time }))} />}
          </div>
          <div>
            {draft.allDay ? "Last day" : "Ends"}
            <DayField aria-label="Last day" value={draft.lastDay} onChange={(lastDay) => lastDay && set({ lastDay })} />
            {!draft.allDay && <TimeField aria-label="Ends at" value={draft.endTime} onChange={(endTime) => endTime && set({ endTime })} />}
          </div>
          {!event && own.length > 1 && (
            <div>
              Calendar
              <Select aria-label="Calendar" value={draft.calendar} options={own.map((c) => ({ value: c.id, label: c.name, icon: <i className="event-dot" style={{ background: colorOf(c) }} /> }))} onChange={(calendar) => set({ calendar })} />
            </div>
          )}
        </div>
        <label className="task-edit-details">
          Place
          <input className="modal-input" dir="auto" aria-label="Place" placeholder="An address, a room or a link" maxLength={500} value={draft.place} onChange={(e) => set({ place: e.target.value })} />
        </label>
        {!times && (
          <p className="setting-error" role="alert">
            It has to end after it starts.
          </p>
        )}
        {notes.length > 0 && <p className="setting-item-description">{notes.join(" ")}</p>}
        <div className="modal-button-container">
          <button type="submit" className="mod-cta" disabled={busy || !draft.title.trim() || !times}>
            {busy ? "Saving…" : "Save"}
          </button>
          {call && <LinkButton to={call}>Open link</LinkButton>}
          {page && <LinkButton to={page}>{from ? `Open in ${from}` : "Open"}</LinkButton>}
          {event && (
            <button type="button" className="mod-warning" disabled={busy} onClick={() => void remove()}>
              Delete
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

const LinkButton = ({ to, children }: { to: string; children: string }) => (
  <button type="button" className="mod-icon-text" onClick={() => window.open(to, "_blank", "noopener,noreferrer")}>
    <ExternalLink size={16} /> {children}
  </button>
);
