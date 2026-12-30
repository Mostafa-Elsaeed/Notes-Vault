"use client";

// What the command prompt can do with the tasks and habits that are there.

import { CalendarDays, CircleCheck, CircleDashed, CornerDownLeft, FileText, Flag, Flame, FolderInput, ListTodo, Timer, Trash2, X } from "@/components/ui/appIcons";
import { addDays, isoDay } from "@/lib/days";
import { isOn, useFeatures } from "@/lib/features";
import { askForFocus } from "@/lib/focus/store";
import { changedBy, hasSymbol, matchesWords } from "@/lib/prompt";
import { keyOf } from "@/lib/promptOwn";
import { PRIORITIES, priorityOf, statusesFor } from "@/lib/tasks/board";
import { backAgain } from "@/lib/tasks/finish";
import { type Task, tagsOf, withDue } from "@/lib/tasks/format";
import { ALL_HABITS, ANY_TIME, areasOf, TIMES } from "@/lib/tasks/habitPlaces";
import { habitDays, habitLabel, habitOf, isDoneToday, isHabit } from "@/lib/tasks/habits";
import { habitList, INBOX, listCalled, listName } from "@/lib/tasks/lists";
import { setHabitsPlace, setTasksLook } from "@/lib/tasks/look";
import { placesOf } from "@/lib/tasks/places";
import type { Quick } from "@/lib/tasks/quick";
import { changeTask, idOf, placeOf, removeTask, saveTask, setHabitDay, setStatus, type TaskItem } from "@/lib/tasks/vault";
import { Dot } from "./Dot";
import { openHabits } from "./HabitsPage";
import type { Step, Suggestion } from "./PromptBox";
import { TaskChips } from "./TaskAdd";
import { openTask, openTasks } from "./TaskDialogs";
import { useLists } from "./useQuickAdd";
import { useStatuses } from "./useStatuses";
import { useTaskActions } from "./useTaskActions";
import { useTaskItems } from "./useTaskItems";
import { useUndo } from "./useUndo";
import { useWorkspace } from "./WorkspaceContext";

const MOST = 6;
/** Under the question whether to delete something. */
export const UNDO_AFTER = "Undo is offered right after it.";

/** Asks before something goes. "No" comes first, so that Enter twice does no harm. */
export const askToDelete = (title: string, what: string, run: () => Promise<unknown>): Step => ({
  title: `Delete ${title}?`,
  placeholder: "Yes or no",
  items: () => ({
    named: [
      { id: "no", title: "No, keep it", icon: <X size={16} />, isBack: true },
      { id: "yes", title: "Yes, delete it", note: what, icon: <Trash2 size={16} />, stays: true, run },
    ],
  }),
});

export function usePromptTasks() {
  const ws = useWorkspace();
  const { vault } = ws;
  const features = useFeatures();
  const { tasks, habits, all } = useTaskItems();
  const own = useLists();
  const routines = useLists(true);
  const statuses = useStatuses();
  const actions = useTaskActions();
  const undo = useUndo();
  const now = new Date();

  const habitsNow = habits.filter(isHabit);
  const doneToday = (item: TaskItem) => isDoneToday(item, habitDays(vault.cachedRead(item.path) ?? "", item.task.repeat!));
  const act = (item: TaskItem, label: string, work: () => Promise<unknown>) => actions.run(item, () => undo.change(item.path, label, work));
  const change = (item: TaskItem, to: (task: Task) => Task) => act(item, `"${item.title}" was changed.`, () => changeTask(ws, item, to));

  const tick = (item: TaskItem): Suggestion => {
    const press = "Mod+Enter";
    if (isHabit(item)) {
      const isDone = doneToday(item);
      return { id: "tick", title: isDone ? "Not done today" : "Done for today", icon: <CircleCheck size={16} />, press, stays: true, run: () => act(item, `"${item.title}" is ${isDone ? "not done" : "done for"} today.`, () => setHabitDay(ws, item, isoDay(now), !isDone)) };
    }
    const to = item.done ? "todo" : "done";
    return { id: "tick", title: item.done ? "Not done yet" : "Mark as done", icon: item.done ? <CircleDashed size={16} /> : <CircleCheck size={16} />, press, stays: true, run: () => act(item, backAgain(item, to) ?? `"${item.title}" is ${item.done ? "not done yet" : "done"}.`, () => setStatus(ws, item, to)) };
  };

  /** What was written about it, with a preview. */
  const written = (item: TaskItem, text: string, quick: Quick): Suggestion[] => {
    if (!text.trim()) return [];
    const ofHabits = isHabit(item);
    const list = quick.list ? listCalled(quick.list, ofHabits ? routines : own, ofHabits) : (item.list ?? undefined);
    let task = changedBy(item.task, quick);
    if (ofHabits && quick.repeat) task = { ...task, due: habitOf(quick, quick.repeat, task.time, now).due };
    const isSaid = quick.marks.length > 0;
    return [
      {
        id: "write",
        title: task.body,
        note: (
          <span className="prompt-chips">
            <TaskChips {...task} list={quick.list ? list! : null} isNewList={!!quick.list && ![...own, ...routines].includes(list!)} tags={tagsOf(task.body)} />
          </span>
        ),
        icon: <CornerDownLeft size={16} />,
        group: isSaid ? "Change it to" : "Change its text to",
        stays: true,
        run: () => act(item, `"${task.body}" was changed.`, () => saveTask(ws, item, { task, status: quick.status ?? undefined, list })),
      },
    ];
  };

  const stepOf = (item: TaskItem): Step => {
    const ofHabits = isHabit(item);
    const day = (id: string, title: string, due: string | null): Suggestion => ({ id, title, icon: <CalendarDays size={16} />, group: "Day", stays: true, run: () => change(item, (t) => withDue(t, due)) });
    const moves = (ofHabits ? routines : own).filter((l) => l !== item.list);
    const named: Suggestion[] = [
      tick(item),
      { id: "open", title: "Open its note", icon: <FileText size={16} />, run: (newLeaf) => openTask(ws, item, newLeaf) },
      ...(isOn("focus", features) && !item.done ? [{ id: "focus", title: "Focus on it", icon: <Timer size={16} />, run: () => askForFocus(item) }] : []),
      ...(ofHabits
        ? []
        : [
            ...statusesFor(item, statuses)
              .filter((s) => s.value !== item.status && s.value !== "done")
              .map(({ value, label, colour }): Suggestion => ({ id: `status ${value}`, title: `Set to ${label}`, icon: <Dot colour={colour} />, group: "Status", stays: true, run: () => act(item, `"${item.title}" is set to ${label}.`, () => saveTask(ws, item, { task: item.task, status: value })) })),
            day("today", "Do it today", isoDay(now)),
            day("tomorrow", "Do it tomorrow", isoDay(addDays(now, 1))),
            day("week", "Do it next week", isoDay(addDays(now, 7))),
            ...(item.task.due ? [day("no day", "No day", null)] : []),
          ]),
      ...PRIORITIES.filter((p) => p.value !== (item.task.priority ?? "none")).map(
        ({ value, label }): Suggestion => ({ id: `priority ${value}`, title: value === "none" ? "No priority" : `${label} priority`, icon: <Flag size={16} className={`task-flag is-${value}`} />, group: "Priority", stays: true, run: () => change(item, (t) => ({ ...t, priority: priorityOf(value) })) }),
      ),
      ...moves.map((l): Suggestion => ({ id: `move ${l}`, title: l === habitList(INBOX) ? "Move out of its routine" : `Move to ${listName(l)}`, icon: <FolderInput size={16} />, group: ofHabits ? "Routine" : "List", stays: true, run: () => act(item, `"${item.title}" is in ${listName(l)} now.`, () => saveTask(ws, item, { task: item.task, list: l })) })),
      { id: "delete", title: "Delete", icon: <Trash2 size={16} />, group: "Delete", press: "Mod+D", step: deleteStep(item) },
    ];
    return {
      title: item.title,
      placeholder: ofHabits ? "Choose, or write a change such as every monday 7am" : "Choose, or write a change such as @friday !high",
      writes: ofHabits ? "habit" : "task",
      items: (text, quick) => {
        const change = written(item, text, quick);
        return hasSymbol(text, quick.marks) || quick.marks.length ? { first: change, named } : { named, last: change };
      },
    };
  };
  const deleteStep = (item: TaskItem) => askToDelete(item.title, UNDO_AFTER, () => act(item, `"${item.title}" was deleted.`, () => removeTask(ws, item)));

  const row = (item: TaskItem): Suggestion => {
    const ofHabits = isHabit(item);
    return {
      id: `item ${idOf(item.path, item.index)}`,
      title: item.title,
      note: ofHabits ? `${habitLabel(item.task.repeat!)}${doneToday(item) ? ", done today" : ""}` : `${placeOf(item)}${item.done ? ", done" : ""}`,
      icon: ofHabits ? <Flame size={16} /> : item.done ? <CircleCheck size={16} /> : <CircleDashed size={16} />,
      group: ofHabits ? "Habits" : "Tasks",
      preview: item.path,
      step: stepOf(item),
    };
  };
  const named = (items: TaskItem[], text: string) => items.filter((i) => !text.trim() || matchesWords(text, i.title));
  const open = [...tasks.filter((t) => !t.done), ...habitsNow.filter((h) => !doneToday(h))];

  /** The lists, days and tags of the tasks, and the routines, times and areas of the habits. */
  const places = () => {
    const { days, lists, tags, done } = placesOf(tasks, own);
    const task = isOn("tasks", features) ? [...days, ...lists, ...tags, done].map((p) => ({ id: p.id, name: p.id.startsWith("/") || p.id.startsWith("#") ? p.name : listName(p.id), ofHabits: false })) : [];
    const habit = isOn("habits", features)
      ? [
          { id: ALL_HABITS, name: "All habits" },
          ...TIMES.map(({ id, name }) => ({ id, name })),
          { id: ANY_TIME, name: "Any time" },
          ...routines.filter((l) => l !== habitList(INBOX)).map((l) => ({ id: l, name: listName(l) })),
          ...areasOf(habitsNow).map((a) => ({ id: `#${a}`, name: `#${a}` })),
        ].map((p) => ({ ...p, ofHabits: true }))
      : [];
    return [...task, ...habit];
  };
  const placeRow = (p: ReturnType<typeof places>[number]): Suggestion => ({
    id: `place ${p.ofHabits} ${p.id}`,
    own: keyOf({ kind: p.ofHabits ? "habits" : "tasks", vault: vault.id, id: p.id }),
    title: p.name,
    note: p.ofHabits ? "Habits" : "Tasks",
    icon: p.ofHabits ? <Flame size={16} /> : <ListTodo size={16} />,
    group: "Go to",
    run: () => {
      if (p.ofHabits) return setHabitsPlace(p.id), openHabits(ws);
      setTasksLook({ place: p.id });
      openTasks(ws);
    },
  });

  return {
    /** Tasks and habits by the words in them, those that are still open first. */
    find: (text: string) => named([...tasks.filter((t) => !t.done), ...habitsNow, ...tasks.filter((t) => t.done)], text).slice(0, MOST).map(row),
    toTick: (text: string): Suggestion[] => named(open, text).map((item) => ({ ...row(item), group: "Mark as done", isAdding: false, stays: true, run: tick(item).run })),
    toDelete: (text: string): Suggestion[] => (text.trim() ? named([...tasks, ...habitsNow], text).slice(0, MOST).map((item) => ({ ...row(item), group: "Delete", step: deleteStep(item) })) : []),
    places: (text: string): Suggestion[] =>
      places()
        .filter((p) => matchesWords(text, `${p.name} go to ${p.ofHabits ? "habits routine" : "tasks list"}`) && matchesSome(text, p.name))
        .slice(0, MOST)
        .map(placeRow),
    place: (ofHabits: boolean, id: string): Suggestion | null => {
      const place = places().find((p) => p.ofHabits === ofHabits && p.id === id);
      return place ? placeRow(place) : null;
    },
    /** Files that are shown as tasks already. */
    paths: new Set(all.filter((i) => i.index < 0).map((i) => i.path)),
  };
}

/** At least one word is of the name itself, and not only "list" or "habits". */
const matchesSome = (text: string, name: string) => text.split(/\s+/).some((word) => word && matchesWords(word, name));
