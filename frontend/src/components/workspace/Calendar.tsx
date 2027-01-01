"use client";

// The small calendar that a button or a command opens. It stays open next to the notes; on a phone it comes from the bottom.

import { CalendarDays, CalendarPlus, EventPlus, FilePlus, FileText, LayoutTemplate, Plus, SECTION_ICONS, Square, SquareCheck, X, TOOL_ICONS } from "@/components/ui/appIcons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonthBar, MonthDays } from "@/components/ui/Month";
import { type Entry, entriesByDay, marksOf } from "@/lib/calendar/entries";
import { calendarOpen, closeCalendar, toggleCalendar } from "@/lib/calendar/open";
import { dayAfterKey, firstWeekday, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { useOtherEvents, useOwnCalendars } from "@/lib/calendar/feeds";
import { type Period, periodNotes, PERIODS } from "@/lib/periodNotes";
import { type Place, placeBeside } from "@/lib/popup";
import { useScreen } from "@/lib/screen";
import { useSettings } from "@/lib/settings";
import { ensurePeriodNote } from "@/lib/templates";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useVaultSettings, useVaultSnapshot } from "./hooks";
import { askForEvent, editEvent } from "./EventDialogs";
import { EventLines } from "./OtherEvents";
import { askForTask } from "./TaskDialogs";
import { choosePeriodTemplate, newFromTemplate, useTemplateFolder } from "./TemplateDialogs";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

const BUTTON = "calendar-button";

export function CalendarRibbonButton() {
  const open = calendarOpen.use();
  const { hint } = useKeyHint();
  return (
    <button
      className={`clickable-icon side-dock-ribbon-action ${BUTTON}${open ? " is-active" : ""}`}
      aria-label="Calendar"
      aria-expanded={open}
      title={`Calendar${hint("calendar:toggle")}`}
      onClick={toggleCalendar}
    >
      <TOOL_ICONS.calendar size={18} />
    </button>
  );
}

/** Opens the note of a day or of its month, which is made when there is none. */
export async function openPeriodNote({ vault, saves, openFile, notice }: Pick<Workspace, "vault" | "saves" | "openFile" | "notice">, period: Period, date: Date, newLeaf = false) {
  try {
    await saves.flush();
    openFile(await ensurePeriodNote(vault, period, date), { newLeaf });
  } catch (error) {
    notice((error as Error).message);
  }
}

function usePeriodNotes(vault: VaultStore, period: Period, snapshot: number) {
  const settings = useVaultSettings(vault, PERIODS[period].settings);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the files of the vault
  return useMemo(() => periodNotes(vault, settings, period), [vault, settings, period, snapshot]);
}

export function CalendarPanel() {
  const { vault } = useWorkspace();
  const on = useFeature("calendar");
  return calendarOpen.use() && on && vault.loaded ? <Panel key={vault.id} /> : null;
}

/** Next to its button, also while that is moved to another place. When it is hidden, at the top right. */
function usePlace(sheet: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  // Another place for the button is a change of the settings.
  const settings = useSettings();
  useLayoutEffect(() => {
    if (sheet) return;
    const update = () => {
      const el = box.current;
      if (!el) return;
      const view = { width: window.innerWidth, height: window.innerHeight };
      const button = (document.querySelector(`.is-ghost .${BUTTON}`) ?? document.querySelector(`.${BUTTON}`))?.getBoundingClientRect();
      const anchor = button?.width ? button : { left: view.width, top: 0, bottom: 0, width: 0 };
      const next = placeBeside(anchor, { width: el.offsetWidth, height: el.scrollHeight + el.offsetHeight - el.clientHeight }, view);
      setPlace((was) => (was && was.left === next.left && was.top === next.top && was.maxHeight === next.maxHeight ? was : next));
    };
    // While the button is held, what is dragged is a copy of it.
    let frame = 0;
    const follow = () => {
      update();
      frame = requestAnimationFrame(follow);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(`.${BUTTON}`)) return;
      cancelAnimationFrame(frame);
      follow();
    };
    const onUp = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [sheet, settings]);
  return { box, place };
}

function Panel() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const sheet = useScreen() === "phone";
  const { box, place } = usePlace(sheet);
  const [chosen, setChosen] = useState(() => new Date());
  const [shown, setShown] = useState(chosen);
  const canAdd = useFeature("tasks");
  const templates = useTemplateFolder(vault);
  const dailyNote = usePeriodNotes(vault, "day", snapshot);
  const monthlyNote = usePeriodNotes(vault, "month", snapshot);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const entries = useMemo(() => entriesByDay(vault, templates), [vault, templates, snapshot]);
  const other = useOtherEvents(shown);
  const canAddEvent = useOwnCalendars().length > 0;
  const today = isoDay(new Date());
  const chosenDay = isoDay(chosen);

  /** What is on a day, without its daily note, which has its own button. */
  const isThere = (path: string) => vault.exists(path) && vault.lockOf(path) === null;
  const on = (date: Date) => {
    const daily = dailyNote(date);
    const list = (entries.get(isoDay(date)) ?? []).filter((e) => e.kind === "task" || e.path !== daily);
    return { list, hasDaily: isThere(daily) };
  };
  const choose = (date: Date) => {
    setChosen(date);
    setShown(date);
  };

  // The keyboard starts on the chosen day, and goes back to where it was.
  const focusDay = useCallback(() => box.current?.querySelector<HTMLElement>(".calendar-day.is-chosen")?.focus({ preventScroll: true }), [box]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const panel = box.current;
    focusDay();
    return () => {
      if (!document.activeElement || document.activeElement === document.body || panel?.contains(document.activeElement)) before?.focus({ preventScroll: true });
    };
  }, [box, focusDay]);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) focusDay();
    moved.current = false;
  }, [chosenDay, focusDay]);

  // The sheet is in front of everything, so Escape and the back button are for it wherever the focus is.
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeCalendar();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [sheet]);

  const open = (e: Entry, newLeaf: boolean) => {
    ws.openFile(e.path, { newLeaf, to: e.task === undefined ? undefined : { task: e.task } });
    if (sheet) closeCalendar();
  };
  const openNote = (period: Period, date: Date, newLeaf: boolean) => {
    void openPeriodNote(ws, period, date, newLeaf);
    if (sheet) closeCalendar();
  };

  /** Opens a window, which the sheet would cover. */
  const ask = (open: () => void) => {
    if (sheet) closeCalendar();
    open();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return e.preventDefault(), closeCalendar();
    if (e.altKey || !(e.target as Element).classList.contains("calendar-day")) return;
    if (e.key === "Enter") return e.preventDefault(), openNote("day", chosen, e.ctrlKey || e.metaKey);
    const next = e.ctrlKey || e.metaKey ? null : dayAfterKey(e.key, chosen, firstWeekday(navigator.language));
    if (!next) return;
    e.preventDefault();
    moved.current = true;
    choose(next);
  };

  const { list, hasDaily } = on(chosen);
  const hasMonthly = isThere(monthlyNote(shown));
  const month = shown.toLocaleDateString(undefined, { month: "long", ...(shown.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const monthLabel = hasMonthly ? `Open the note of ${month}` : `Create a note for ${month}`;
  const openMonth = (e: React.MouseEvent) => openNote("month", shown, e.ctrlKey || e.metaKey);
  const panel = (
    <div
      ref={box}
      className={`calendar-panel${sheet ? " menu is-sheet" : ""}`}
      role="dialog"
      aria-label="Calendar"
      // Not visibility: what is hidden that way cannot take the focus.
      style={sheet ? undefined : (place ?? { opacity: 0, left: 0, top: 0 })}
      onKeyDown={onKeyDown}
    >
      <div className="calendar-head">
        <MonthBar shown={shown} onShow={setShown} onToday={() => choose(new Date())} onMonth={{ label: monthLabel, press: openMonth }} />
        <button className="clickable-icon" aria-label="Close calendar" onClick={closeCalendar}>
          <X size={18} />
        </button>
      </div>
      <div className="calendar-days">
        <MonthDays shown={shown} weeks={6}>
          {({ date, day, state }) => {
            const { list, hasDaily } = on(date);
            const events = other.days.get(day)?.length ?? 0;
            const count = list.length + events + Number(hasDaily);
            return (
              <button
                className={`calendar-day${state}${day === chosenDay ? " is-chosen" : ""}`}
                aria-pressed={day === chosenDay}
                aria-label={`${date.toLocaleDateString(undefined, { dateStyle: "full" })}${count ? `, ${count} ${count === 1 ? "entry" : "entries"}` : ""}`}
                tabIndex={day === chosenDay ? 0 : -1}
                onClick={() => choose(date)}
                onDoubleClick={(e) => openNote("day", date, e.ctrlKey || e.metaKey)}
              >
                {date.getDate()}
                <span className="calendar-marks">
                  {marksOf(list, hasDaily, day < today, events > 0).map((mark) => (
                    <i key={mark} className={`is-${mark}`} />
                  ))}
                </span>
              </button>
            );
          }}
        </MonthDays>
      </div>
      <div className="calendar-month">
        <PeriodRow period="month" has={hasMonthly} label={monthLabel} canChoose={templates !== null} onOpen={openMonth} onChoose={() => ask(() => choosePeriodTemplate("month"))} />
      </div>
      <section className="calendar-agenda" aria-label="On this day">
        <h3>{chosen.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</h3>
        <PeriodRow
          period="day"
          has={hasDaily}
          label={hasDaily ? "Open daily note" : "Create daily note"}
          canChoose={templates !== null}
          onOpen={(e) => openNote("day", chosen, e.ctrlKey || e.metaKey)}
          onChoose={() => ask(() => choosePeriodTemplate("day"))}
        />
        {templates && (
          <button className="calendar-entry" onClick={() => ask(() => newFromTemplate(chosenDay))}>
            <FilePlus size={16} />
            <span>New note from template</span>
          </button>
        )}
        {canAdd && (
          <button className="calendar-entry" onClick={() => ask(() => askForTask({ day: chosenDay }))}>
            <Plus size={16} />
            <span>Add task</span>
          </button>
        )}
        {canAddEvent && (
          <button className="calendar-entry" onClick={() => ask(() => askForEvent(chosenDay))}>
            <EventPlus size={16} />
            <span>Add event</span>
          </button>
        )}
        <EventLines list={other.days.get(chosenDay) ?? []} calendars={other.calendars} onEdit={(event) => ask(() => editEvent(event))} />
        {list.map((e) => (
          <button
            key={`${e.path}:${e.task ?? ""}`}
            className={`calendar-entry${e.done ? " is-done" : e.kind === "task" && chosenDay < today ? " is-late" : ""}`}
            title={e.path}
            onClick={(event) => open(e, event.ctrlKey || event.metaKey)}
          >
            {e.kind === "note" ? <FileText size={16} /> : e.done ? <SquareCheck size={16} /> : <Square size={16} />}
            <span dir="auto">
              {e.title}
              <small>{e.from}</small>
            </span>
          </button>
        ))}
        {(other.calendars?.length === 0 || Object.keys(other.problems).length > 0) && (
          <button className="calendar-entry is-hint" onClick={() => ask(() => ws.openSettings("calendars"))}>
            <SECTION_ICONS.calendars size={16} />
            <span>{other.calendars?.length ? "A calendar could not be read" : "Show Google or Outlook here"}</span>
          </button>
        )}
      </section>
    </div>
  );
  return createPortal(
    sheet ? (
      <>
        <div className="popup-backdrop" onClick={closeCalendar} />
        {panel}
      </>
    ) : (
      panel
    ),
    document.body,
  );
}

interface PeriodRowProps {
  period: Period;
  has: boolean;
  label: string;
  canChoose: boolean;
  onOpen: (e: React.MouseEvent) => void;
  onChoose: () => void;
}

/** Opens or makes the note of the day or the month; beside it is what such notes start with. */
function PeriodRow({ period, has, label, canChoose, onOpen, onChoose }: PeriodRowProps) {
  const choose = `Template for ${PERIODS[period].word} notes`;
  return (
    <div className="calendar-period">
      <button className="calendar-entry" onClick={onOpen}>
        {has ? <CalendarDays size={16} /> : <CalendarPlus size={16} />}
        <span>{label}</span>
      </button>
      {canChoose && (
        <button className="clickable-icon" aria-label={choose} title={choose} onClick={onChoose}>
          <LayoutTemplate size={16} />
        </button>
      )}
    </div>
  );
}
