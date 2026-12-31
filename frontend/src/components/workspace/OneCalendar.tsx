"use client";

// A line of the settings for each calendar whose events are shown.

import { useState } from "react";
import { Trash2 } from "@/components/ui/appIcons";
import { Select } from "@/components/ui/Select";
import { api, CALENDAR_COLORS, type OtherCalendar } from "@/lib/api";
import { colorOf } from "@/lib/calendar/events";
import { changeCalendars } from "@/lib/calendar/feeds";
import { Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export const COLORS = CALENDAR_COLORS.map((color) => ({ value: color, label: color[0].toUpperCase() + color.slice(1), icon: <i className="event-dot" style={{ background: colorOf({ color }) }} /> }));

/** Its colour, its name, and whether it is shown. */
export function OneCalendar({ calendar, problem }: { calendar: OtherCalendar; problem?: string }) {
  const { notice } = useWorkspace();
  const [name, setName] = useState(calendar.name);
  const [isSure, setSure] = useState(false);
  const run = (work: () => Promise<unknown>) => void changeCalendars(work).catch((e: Error) => notice(e.message));
  const change = (patch: Partial<Pick<OtherCalendar, "name" | "color" | "isOn">>) => run(() => api.calendars.change(calendar.id, patch));
  const rename = () => {
    if (!name.trim()) return setName(calendar.name);
    if (name.trim() !== calendar.name) change({ name: name.trim() });
  };
  return (
    <div className="other-calendar">
      <Select aria-label={`Colour of ${calendar.name}`} value={calendar.color} options={COLORS} onChange={(color) => change({ color })} />
      <div className="other-calendar-name">
        <input aria-label="Name of the calendar" dir="auto" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <small className={problem ? "is-problem" : undefined}>{problem ?? (!calendar.account ? calendar.host : calendar.canChange ? "Events can be changed here" : "Only to look at")}</small>
      </div>
      <Toggle label={`Show ${calendar.name}`} value={calendar.isOn} onChange={(isOn) => change({ isOn })} />
      {!calendar.account && (isSure ? (
        <button className="mod-warning" onClick={() => run(() => api.calendars.remove(calendar.id))} onBlur={() => setSure(false)} autoFocus>
          Remove?
        </button>
      ) : (
        <button className="clickable-icon" aria-label={`Remove ${calendar.name}`} title="Remove from Quanta" onClick={() => setSure(true)}>
          <Trash2 size={16} />
        </button>
      ))}
    </div>
  );
}
