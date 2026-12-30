"use client";

// The page with the habits: routines and areas at the side, the last seven days with one tap each, and how it goes.

import { Flame, Moon, Plus, Repeat, Sun, Sunrise, TOOL_ICONS } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { useWidth } from "@/components/ui/useWidth";
import { isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { ALL_HABITS, ANY_TIME, areasOf, byTime, isAt, TIMES } from "@/lib/tasks/habitPlaces";
import { habitDays, habitOf, isHabit, isWaiting } from "@/lib/tasks/habits";
import { habitList, INBOX, isHabitList, listCalled, listName } from "@/lib/tasks/lists";
import { emojiOf } from "@/lib/tasks/places";
import { idOf, moveToList, placeOf, type TaskItem } from "@/lib/tasks/vault";
import { HABITS_TAB } from "@/lib/viewTab";
import { HabitForm, type HabitStart } from "./HabitForm";
import { HabitMonth, type HabitRow, HabitSummary, HabitTable } from "./HabitTable";
import { ReminderHint } from "./Reminders";
import { type AddKind, TaskAdd, useLists, withTag } from "./TaskAdd";
import { Dot } from "./Dot";
import { ListButtons, useListEditor, useListLooks } from "./TaskList";
import { TaskFilter, TaskPage, useTaskPane } from "./TaskPage";
import { iconOf, ListPlaces, PlaceButton } from "./TaskSide";
import { useKeyHint } from "./useShortcuts";
import { useTaskItems } from "./useTaskItems";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

const IDEAS: HabitStart[] = [{ text: "Drink water" }, { text: "Read 20 pages", time: "20:00" }, { text: "Walk", time: "14:00" }, { text: "Plan the day", time: "08:00" }];
const ICONS: Record<string, ReactNode> = {
  [ALL_HABITS]: <Repeat size={16} />,
  morning: <Sunrise size={16} className="habit-morning" />,
  afternoon: <Sun size={16} className="habit-afternoon" />,
  evening: <Moon size={16} className="habit-evening" />,
  [ANY_TIME]: <Flame size={16} />,
};
/** From here on, the places are at the side, and a habit opens beside the page. */
const SIDE_FROM = 700;
const DETAIL_FROM = 1000;

export const openHabits = (ws: Pick<Workspace, "openFile">) => ws.openFile(HABITS_TAB);

export function HabitsRibbonButton() {
  const ws = useWorkspace();
  const { hint } = useKeyHint();
  return (
    <button className="clickable-icon side-dock-ribbon-action" aria-label="Habits" title={`Habits${hint("tasks:habits")}`} onClick={() => openHabits(ws)}>
      <TOOL_ICONS.habits size={18} />
    </button>
  );
}

/** What comes back every few minutes is there again while the page is open. */
function useMinute() {
  const [, setNow] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

export function HabitsPage() {
  const ws = useWorkspace();
  const { vault } = ws;
  const { habits: items, all } = useTaskItems();
  useMinute();
  const remindersOn = useFeature("reminders");
  const [measure, width] = useWidth();
  const hasSide = width >= SIDE_FROM;
  const hasPane = width >= DETAIL_FROM;
  const lookOf = useListLooks();
  const rowOf = (item: TaskItem): HabitRow => ({ item, repeat: item.task.repeat!, days: habitDays(vault.cachedRead(item.path) ?? "", item.task.repeat!) });
  const { actions, pane, chosen } = useTaskPane(all, lookOf, hasPane, (item, does) => isHabit(item) && <HabitSummary row={rowOf(item)} actions={does} />);

  const habits = useMemo(() => items.filter(isHabit).sort(byTime), [items]);
  const areas = areasOf(habits);
  const [wanted, setPlace] = useState<string>(ALL_HABITS);
  const [filter, setFilter] = useState("");
  /** The number makes a new form of each that is opened. */
  const [form, setForm] = useState<{ start: HabitStart; nr: number } | null>(null);

  const place = (id: string, name: string, icon: ReactNode = ICONS[id]) => ({ id, name, icon, open: habits.filter((h) => isAt(h, id)).length });
  const times = [place(ALL_HABITS, "All habits"), ...TIMES.map((r) => place(r.id, r.name)), place(ANY_TIME, "Any time")];
  const tags = areas.map((area) => place(`#${area}`, area, <Dot colour={lookOf(area).colour} />));
  const lists = useLists(true);
  const inbox = habitList(INBOX);
  // What is in none of them is only among all habits.
  const routines = lists.filter((l) => l !== inbox).map((list) => {
    const at = { ...place(list, listName(list)), ...emojiOf(listName(list)) };
    return { ...at, icon: iconOf(at, lookOf) };
  });
  const editing = useListEditor(lookOf, setPlace, true);
  const places = [...times, ...routines, ...tags];
  // An area goes with its last habit.
  const here = places.find((p) => p.id === wanted) ?? times[0];

  const rows = habits.map(rowOf);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter(({ item }) => isAt(item, here.id) && words.every((w) => `${item.title} ${item.tags.join(" ")}`.toLowerCase().includes(w)));

  const now = new Date();
  const today = isoDay(now);
  const forToday = rows.filter(({ item, days }) => days.done.has(today) || isWaiting(item, now));
  const done = forToday.filter(({ days }) => days.done.has(today)).length;
  const best = Math.max(0, ...rows.map((r) => r.days.streak));
  const progress = forToday.length > 0 && (
    <div className="habits-today">
      <span>
        Today&apos;s check-ins <b>{`${done} / ${forToday.length}`}</b>
      </span>
      <progress value={done} max={forToday.length} aria-label="Done today" />
      <small>{done === forToday.length ? "All done today" : best > 0 ? `Best streak now: ${best}` : "One tap on a day checks it"}</small>
    </div>
  );

  /** What a new one gets so that it is seen here. */
  const start: HabitStart = {
    list: isHabitList(here.id) ? here.id : undefined,
    time: TIMES.find((r) => r.id === here.id)?.time, area: here.id.startsWith("#") ? here.id.slice(1) : undefined };
  const kind: AddKind = {
    name: "habit",
    example: "Read every day 9pm #learning",
    buttons: { Repeat: "Repeat", Time: "Time", Reminder: "Reminder", List: "Routine", Tag: "Area" },
    ofHabits: true,
    read: (quick, lists) => {
      const task = habitOf(quick, "every day", start.time ?? null);
      return { list: quick.list ? listCalled(quick.list, lists, true) : (start.list ?? inbox), task: { ...task, body: withTag(task.body, start.area) } };
    },
  };
  const ask = (from: HabitStart) => setForm((f) => ({ start: from, nr: (f?.nr ?? 0) + 1 }));

  return (
    <TaskPage
      measure={measure}
      kind="habits"
      side={
        hasSide && (
          <nav className="tasks-side" aria-label="Times, routines and areas">
            <h2>Views</h2>
            {times.map((p) => (
              <PlaceButton key={p.id} place={p} name={p.name} icon={p.icon} isHere={p === here} onClick={() => setPlace(p.id)} />
            ))}
            <ListPlaces title="Routines" hint="Make one, such as Morning routine or Gym days, and add your habits to it." lists={routines} place={here.id} lookOf={lookOf} onPlace={setPlace} editing={editing} />
            <h2>Areas</h2>
            {tags.length ? tags.map((p) => <PlaceButton key={p.id} place={p} name={p.name} icon={p.icon} isHere={p === here} onClick={() => setPlace(p.id)} />) : <p>Write #health in a habit to give it an area.</p>}
            {progress}
          </nav>
        )
      }
      title={
        hasSide ? (
          <h1 dir="auto">
            {here.name} <span className="tree-item-flair">{now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</span>
          </h1>
        ) : (
          <div className="tasks-where">
            <Select className="tasks-show" aria-label="Show" value={here.id} options={places.map((p) => ({ value: p.id, label: p.name, icon: p.icon, hint: p.open || undefined }))} onChange={setPlace} />
            <ListButtons list={isHabitList(here.id) ? here.id : null} editing={editing} />
          </div>
        )
      }
      tools={
        <>
          <TaskFilter of="habits" value={filter} onChange={setFilter} />
          <button className="mod-cta habit-new" aria-expanded={!!form} onClick={() => (form ? setForm(null) : ask(start))}>
            <Plus size={16} /> New habit
          </button>
        </>
      }
      pane={pane}
    >
      {form ? <HabitForm key={form.nr} start={form.start} areas={areas} lists={lists} onClose={() => setForm(null)} /> : <TaskAdd key={here.id} as={kind} />}
      {remindersOn && <ReminderHint items={habits} what="habits" />}
      {!hasSide && progress}
      {shown.length > 0 ? (
        <>
          <HabitTable rows={shown} actions={actions} lookOf={lookOf} chosen={chosen} hasPane={hasPane} />
          <HabitMonth rows={shown} />
        </>
      ) : habits.length ? (
        <p className="tasks-empty">{isHabitList(here.id) ? "No habits in this routine yet. Write one above, or add one that you have." : "No habits here. Add one above."}</p>
      ) : (
        !form && (
          <div className="tasks-empty">
            <Flame size={24} />
            What do you want to do every day, or on some days of the week?
            <div className="habit-ideas">
              {IDEAS.map((idea) => (
                <button key={idea.text} className="habit-choice" onClick={() => ask(idea)}>
                  {idea.text}
                </button>
              ))}
            </div>
          </div>
        )
      )}
      {isHabitList(here.id) && <AddToRoutine key={`to ${here.id}`} name={here.name} habits={habits.filter((h) => !isAt(h, here.id))} onAdd={(habit) => void actions.run(habit, () => moveToList(ws, habit, here.id))} />}
    </TaskPage>
  );
}

/** The habits that are not in a routine yet, or in another one. A press adds one. */
function AddToRoutine({ name, habits, onAdd }: { name: string; habits: TaskItem[]; onAdd: (habit: TaskItem) => void }) {
  const { some, more } = useSome(habits, 20);
  if (!habits.length) return null;
  return (
    <section className="habit-add-to" aria-label={`Add your habits to ${name}`}>
      <h2>Add your habits to {name}</h2>
      <div className="habit-ideas">
        {some.map((habit) => (
          <button key={idOf(habit.path, habit.index)} className="habit-choice" title={`From: ${placeOf(habit)}`} onClick={() => onAdd(habit)}>
            <Plus size={14} /> {habit.title}
          </button>
        ))}
      </div>
      {more}
    </section>
  );
}
