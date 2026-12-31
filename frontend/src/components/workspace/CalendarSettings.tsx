"use client";

// Calendars of Google, Outlook and others, whose events are shown beside the notes and tasks.

import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { api, CALENDAR_COLORS } from "@/lib/api";
import { changeCalendars, useCalendars, useOtherEvents } from "@/lib/calendar/feeds";
import { isAllowed, useFeature } from "@/lib/features";
import { ConnectedAccounts } from "./ConnectedAccounts";
import { COLORS, OneCalendar } from "./OneCalendar";
import { OwnSetting } from "./OwnFeature";
import { Setting } from "./ui";


export function CalendarSettings() {
  const hasOthers = useFeature("calendars");
  return (
    <>
      <h2>Calendars</h2>
      {isAllowed("calendar") && (
        <OwnSetting id="calendar" description="The small calendar and its button at the side. When off, they are hidden. Your daily notes, tasks and other calendars stay." />
      )}
      {hasOthers && <OtherCalendars />}
    </>
  );
}

function OtherCalendars() {
  const calendars = useCalendars();
  const [now] = useState(() => new Date());
  const { problems } = useOtherEvents(now);
  const byAddress = (calendars ?? []).filter((c) => !c.account);
  return (
    <>
      <ConnectedAccounts calendars={calendars ?? []} problems={problems} />
      <h3>Calendars by address</h3>
      <p className="setting-item-description">Events of any other calendar, in the small calendar and in the calendar of the tasks. They are only shown here: you change them where they are from.</p>
      {byAddress.map((c) => <OneCalendar key={c.id} calendar={c} problem={problems[c.id]} />)}
      <h3>Add a calendar</h3>
      <AddCalendar next={CALENDAR_COLORS[(calendars?.length ?? 0) % CALENDAR_COLORS.length]} key={calendars?.length ?? 0} />
      <Where />
    </>
  );
}

function AddCalendar({ next }: { next: string }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState(next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await changeCalendars(() => api.calendars.add({ url, name, color }));
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="other-calendar-new" onSubmit={(e) => void add(e)}>
      {/* The address is as good as a password. */}
      <Setting name="Address" description="It starts with https:// and often ends with .ics.">
        <input aria-label="Address of the calendar" type="url" autoComplete="off" spellCheck={false} placeholder="https://…" value={url} required onChange={(e) => setUrl(e.target.value.replace(/^\s*webcal:\/\//i, "https://"))} />
      </Setting>
      <Setting name="Name and colour">
        <input aria-label="Name" dir="auto" placeholder="Work" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <Select aria-label="Colour" value={color} options={COLORS} onChange={setColor} />
      </Setting>
      {error && (
        <p className="is-problem" role="alert">
          {error}
        </p>
      )}
      <div className="setting-actions">
        <button className="mod-cta" disabled={busy || !url.trim()}>
          {busy ? "Looking…" : "Add calendar"}
        </button>
      </div>
    </form>
  );
}

const Where = () => (
  <div className="other-calendar-where">
    <h3>Where the address is</h3>
    <details>
      <summary>Google Calendar</summary>
      <ol>
        <li>Open Google Calendar on a computer, then its settings.</li>
        <li>Under “Settings for my calendars”, choose the calendar, then “Integrate calendar”.</li>
        <li>Copy the “Secret address in iCal format”.</li>
      </ol>
      <p>With an account from work or school, the admin may have turned this address off.</p>
    </details>
    <details>
      <summary>Outlook</summary>
      <ol>
        <li>Open Outlook in a browser, then Settings, Calendar, Shared calendars.</li>
        <li>Under “Publish a calendar”, choose the calendar and “Can view all details”, then Publish.</li>
        <li>Copy the ICS link, not the HTML one.</li>
      </ol>
      <p>With an account from work or school, the admin may have turned this off.</p>
    </details>
    <details>
      <summary>Other calendars</summary>
      <p>Any calendar with an address in iCal format works, such as those of iCloud, Nextcloud, schools or sports clubs.</p>
    </details>
    <p className="setting-item-description">Whoever has this address can read the calendar, so do not pass it on. This server keeps it encrypted, and looks for changes every 10 minutes. Google and Outlook can take longer to put a new event into it.</p>
  </div>
);
