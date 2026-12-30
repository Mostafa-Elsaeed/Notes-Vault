"use client";

// The small calendar that a button or a command opens. It stays open next to the notes; on a phone it comes from the bottom.

import { CalendarDays, CalendarPlus, FilePlus, FileText, LayoutTemplate, Plus, Square, SquareCheck, X, TOOL_ICONS } from "@/components/ui/appIcons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonthBar, MonthDays } from "@/components/ui/Month";
import { type Entry, entriesByDay, marksOf } from "@/lib/calendar/entries";
import { calendarOpen, closeCalendar, toggleCalendar } from "@/lib/calendar/open";
import { DAILY_SETTINGS, dailyNotes } from "@/lib/dailyNote";
import { dayAfterKey, firstWeekday, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { type Place, placeBeside } from "@/lib/popup";
import { useScreen } from "@/lib/screen";
import { ensureDailyNote } from "@/lib/templates";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useVaultSettings, useVaultSnapshot } from "./hooks";
import { askForTask } from "./TaskDialogs";
import { chooseDailyTemplate, newFromTemplate, useTemplateFolder } from "./TemplateDialogs";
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

/** Opens the daily note of a day, which is made when there is none. */
export async function openDailyNote({ vault, openFile, notice }: Pick<Workspace, "vault" | "openFile" | "notice">, date: Date, newLeaf = false) {
  try {
    openFile(await ensureDailyNote(vault, date), { newLeaf });
  } catch (error) {
    notice((error as Error).message);
  }
}

function useDailyNotes(vault: VaultStore, snapshot: number) {
  const settings = useVaultSettings(vault, DAILY_SETTINGS);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the files of the vault
  return useMemo(() => dailyNotes(vault, settings), [vault, settings, snapshot]);
}

export function CalendarPanel() {
  const { vault } = useWorkspace();
  const on = useFeature("calendar");
  return calendarOpen.use() && on && vault.loaded ? <Panel key={vault.id} /> : null;
}

/** Next to its button. When that is hidden, at the top right. */
function usePlace(sheet: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    if (sheet) return;
    const update = () => {
      const el = box.current;
      if (!el) return;
      const view = { width: window.innerWidth, height: window.innerHeight };
      const button = document.querySelector(`.${BUTTON}`)?.getBoundingClientRect();
      const anchor = button?.width ? button : { left: view.width, top: 0, bottom: 0, width: 0 };
      setPlace(placeBeside(anchor, { width: el.offsetWidth, height: el.scrollHeight + el.offsetHeight - el.clientHeight }, view));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [sheet]);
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
  const dailyNote = useDailyNotes(vault, snapshot);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const entries = useMemo(() => entriesByDay(vault, templates), [vault, templates, snapshot]);
  const today = isoDay(new Date());
  const chosenDay = isoDay(chosen);

  /** What is on a day, without its daily note, which has its own button. */
  const on = (date: Date) => {
    const daily = dailyNote(date);
    const list = (entries.get(isoDay(date)) ?? []).filter((e) => e.kind === "task" || e.path !== daily);
    return { list, hasDaily: vault.exists(daily) && vault.lockOf(daily) === null };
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
  const openDaily = (date: Date, newLeaf: boolean) => {
    void openDailyNote(ws, date, newLeaf);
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
    if (e.key === "Enter") return e.preventDefault(), openDaily(chosen, e.ctrlKey || e.metaKey);
    const next = e.ctrlKey || e.metaKey ? null : dayAfterKey(e.key, chosen, firstWeekday(navigator.language));
    if (!next) return;
    e.preventDefault();
    moved.current = true;
    choose(next);
  };

  const { list, hasDaily } = on(chosen);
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
        <MonthBar shown={shown} onShow={setShown} onToday={() => choose(new Date())} />
        <button className="clickable-icon" aria-label="Close calendar" onClick={closeCalendar}>
          <X size={18} />
        </button>
      </div>
      <div className="calendar-days">
        <MonthDays shown={shown} weeks={6}>
          {({ date, day, state }) => {
            const { list, hasDaily } = on(date);
            const count = list.length + Number(hasDaily);
            return (
              <button
                className={`calendar-day${state}${day === chosenDay ? " is-chosen" : ""}`}
                aria-pressed={day === chosenDay}
                aria-label={`${date.toLocaleDateString(undefined, { dateStyle: "full" })}${count ? `, ${count} ${count === 1 ? "entry" : "entries"}` : ""}`}
                tabIndex={day === chosenDay ? 0 : -1}
                onClick={() => choose(date)}
                onDoubleClick={(e) => openDaily(date, e.ctrlKey || e.metaKey)}
              >
                {date.getDate()}
                <span className="calendar-marks">
                  {marksOf(list, hasDaily, day < today).map((mark) => (
                    <i key={mark} className={`is-${mark}`} />
                  ))}
                </span>
              </button>
            );
          }}
        </MonthDays>
      </div>
      <section className="calendar-agenda" aria-label="On this day">
        <h3>{chosen.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</h3>
        <div className="calendar-daily">
          <button className="calendar-entry" onClick={(e) => openDaily(chosen, e.ctrlKey || e.metaKey)}>
            {hasDaily ? <CalendarDays size={16} /> : <CalendarPlus size={16} />}
            <span>{hasDaily ? "Open daily note" : "Create daily note"}</span>
          </button>
          {templates && (
            <button className="clickable-icon" aria-label="Template for daily notes" title="Template for daily notes" onClick={() => ask(chooseDailyTemplate)}>
              <LayoutTemplate size={16} />
            </button>
          )}
        </div>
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
