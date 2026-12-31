"use client";

// The bell with what was missed. Each line can be done, moved to another day, opened or put away right there.

import { Check, CircleCheck, Flame, TOOL_ICONS, X } from "@/components/ui/appIcons";
import { type ReactNode, useCallback, useMemo } from "react";
import { Popover } from "@/components/ui/Popover";
import { showTime } from "@/lib/clock";
import { addDays, dayLabel, isoDay } from "@/lib/days";
import { useFeature, useHasTasks } from "@/lib/features";
import { useSettings } from "@/lib/settings";
import { createStore } from "@/lib/store";
import { habitLabel } from "@/lib/tasks/habits";
import type { Missed } from "@/lib/tasks/missed";
import { missedNow, putAway } from "@/lib/tasks/missedStore";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { placeOf, setHabitDay } from "@/lib/tasks/vault";
import { currentOrder } from "@/lib/tools";
import { useMinute, useVaultSettings } from "./hooks";
import { openTask } from "./TaskDialogs";
import { type TaskActions, useTaskActions } from "./useTaskActions";
import { useKeyHint } from "./useShortcuts";
import { useTaskItems } from "./useTaskItems";
import { useWorkspace } from "./WorkspaceContext";

const BUTTON = "missed-button";
/** The button that the panel is open at. */
const panel = createStore<HTMLElement | null>(null);

export function toggleMissed() {
  if (panel.get()) return panel.set(null);
  const seen = [...document.querySelectorAll<HTMLElement>(`.${BUTTON}, .sidebar-toggle-button`)].filter((el) => el.offsetWidth > 0);
  // The user can hide the bell. The panel then opens at the edge.
  panel.set(seen.find((el) => el.classList.contains(BUTTON)) ?? seen[0] ?? document.body);
}

function useMissed() {
  const { vault } = useWorkspace();
  const { all } = useTaskItems();
  const settings = useVaultSettings(vault, TASK_SETTINGS);
  const minute = useMinute();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the minute stands for the time
  const missed = useMemo(() => (vault.loaded ? missedNow(vault, all, settings) : []), [vault, all, settings, minute]);
  return { missed, all };
}

/** @param isInHeader Above the notes, on a screen where the bar is closed. There it is only seen when there is something. */
export function MissedButton({ isInHeader = false }: { isInHeader?: boolean }) {
  const on = useFeature("missed");
  const hasTasks = useHasTasks();
  return on && hasTasks ? <BellButton isInHeader={isInHeader} /> : null;
}

function BellButton({ isInHeader }: { isInHeader: boolean }) {
  const { missed } = useMissed();
  const { hint } = useKeyHint();
  const isOpen = panel.use() !== null;
  useSettings();
  const n = missed.length;
  if (isInHeader && ((!n && !isOpen) || currentOrder().hidden.includes("missed"))) return null;
  const label = n ? `Missed: ${n}` : "Nothing missed";
  return (
    <button
      className={`clickable-icon ${isInHeader ? "is-in-header" : "side-dock-ribbon-action"} ${BUTTON}${isOpen ? " is-active" : ""}`}
      aria-label={label}
      aria-expanded={isOpen}
      title={`${label}${hint("tasks:missed")}`}
      onClick={(e) => panel.set(panel.get() ? null : e.currentTarget)}
    >
      <TOOL_ICONS.missed size={18} />
      {n > 0 && <span className="missed-count">{n > 9 ? "9+" : n}</span>}
    </button>
  );
}

export function MissedPanel() {
  const at = panel.use();
  return at ? <Panel at={at} /> : null;
}

const GROUPS: { kind: Missed["kind"]; title: string }[] = [
  { kind: "task", title: "Tasks" },
  { kind: "habit", title: "Habits" },
  { kind: "reminder", title: "Reminded you" },
];

function Panel({ at }: { at: HTMLElement }) {
  const ws = useWorkspace();
  const { missed, all } = useMissed();
  const actions = useTaskActions();
  const close = useCallback(() => panel.set(null), []);
  const away = (some: Missed[]) => void putAway(ws.vault, all, some).catch((error: Error) => ws.notice(error.message));
  return (
    <Popover at={at} title="Missed" onClose={close}>
      <div className="missed">
        <header>
          <h2>Missed</h2>
          {missed.length > 1 && <button onClick={() => away(missed)}>Put all away</button>}
          <button className="clickable-icon" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {!missed.length && (
          <p className="tasks-empty">
            <CircleCheck size={24} />
            Nothing missed. Tasks whose time has passed and habits that were not done come here.
          </p>
        )}
        {GROUPS.map(({ kind, title }) => {
          const some = missed.filter((m) => m.kind === kind);
          return (
            some.length > 0 && (
              <section key={kind} aria-label={title}>
                <h3>
                  {title} <span>{some.length}</span>
                </h3>
                <ul>
                  {some.map((one) => (
                    <Line key={one.keys[0]} one={one} actions={actions} onAway={() => away([one])} onOpen={() => (close(), openTask(ws, one.item))} />
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </div>
    </Popover>
  );
}

interface LineProps {
  one: Missed;
  actions: TaskActions;
  onAway: () => void;
  onOpen: () => void;
}

function Line({ one, actions, onAway, onOpen }: LineProps) {
  const { kind, item, days, time } = one;
  const busy = actions.isBusy(item);
  const now = new Date();
  const today = isoDay(now);
  const when = [dayLabel(days[0], now), time && showTime(time)].filter(Boolean).join(", ");
  const isHabit = kind === "habit";
  const says = isHabit ? [habitLabel(item.task.repeat!), time && showTime(time)].filter(Boolean).join(" · ") : `${when} · ${placeOf(item)}`;
  return (
    <li className="missed-line">
      {isHabit ? (
        <Flame className="missed-icon" size={18} aria-hidden="true" />
      ) : (
        <input type="checkbox" className="task-list-item-checkbox" aria-label={`Done: ${item.title}`} checked={false} disabled={busy} onChange={() => actions.tick(item)} />
      )}
      <button className="missed-name" title="Open its note" onClick={onOpen}>
        <span dir="auto">{item.title}</span>
        <small className={kind === "task" ? "is-late" : ""}>{says}</small>
      </button>
      <button className="clickable-icon" aria-label={`Put away: ${item.title}`} title="Put away" onClick={onAway}>
        <X size={16} />
      </button>
      <div className="missed-choices">
        {isHabit && <HabitDays one={one} actions={actions} busy={busy} />}
        {kind === "task" && (
          <>
            {days[0] < today && <Choice busy={busy} label={`Move to today: ${item.title}`} onClick={() => actions.setDay(item, today)}>Today</Choice>}
            <Choice busy={busy} label={`Move to tomorrow: ${item.title}`} onClick={() => actions.setDay(item, isoDay(addDays(now, 1)))}>Tomorrow</Choice>
          </>
        )}
      </div>
    </li>
  );
}

/** A tap on a day says that it was done then. */
function HabitDays({ one: { item, days }, actions, busy }: { one: Missed; actions: TaskActions; busy: boolean }) {
  const ws = useWorkspace();
  const now = new Date();
  return days.map((day) => (
    <Choice key={day} busy={busy} label={`${item.title}: done on ${dayLabel(day, now)}`} onClick={() => void actions.run(item, () => setHabitDay(ws, item, day, true))}>
      <Check size={14} /> {dayLabel(day, now)}
    </Choice>
  ));
}

const Choice = ({ busy, label, onClick, children }: { busy: boolean; label?: string; onClick: () => void; children: ReactNode }) => (
  <button className="choice" disabled={busy} aria-label={label} title={label} onClick={onClick}>
    {children}
  </button>
);
