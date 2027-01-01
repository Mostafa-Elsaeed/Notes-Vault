"use client";

// What can be done with a task that is shown, in the list, on the board and in the calendar.

import { CalendarDays, CircleCheck, CircleDashed, CircleDot, FileText, FilePlus, Flag, Pencil, Timer, Trash2 } from "@/components/ui/appIcons";
import { type ReactNode, useState } from "react";
import { addDays, isoDay } from "@/lib/days";
import { isOn } from "@/lib/features";
import { askForFocus } from "@/lib/focus/store";
import { PRIORITIES, priorityOf, statusesFor } from "@/lib/tasks/board";
import { isHabit } from "@/lib/tasks/habits";
import { backAgain } from "@/lib/tasks/finish";
import { withWhen } from "@/lib/tasks/format";
import type { Status } from "@/lib/tasks/lines";
import { changeTask, idOf, isWhole, makeNote, setStatus, type TaskItem } from "@/lib/tasks/vault";
import { Dot } from "./Dot";
import { deleteTask, editTask, openTask } from "./TaskDialogs";
import type { MenuItem } from "./ui";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

export interface TaskActions {
  /** Shows it with all its fields. */
  open: (item: TaskItem) => void;
  isBusy: (item: TaskItem) => boolean;
  run: (item: TaskItem, work: () => Promise<unknown>) => Promise<void>;
  tick: (item: TaskItem) => void;
  /** @param time Undefined when it stays the same, null for none. */
  setDay: (item: TaskItem, day: string | null, time?: string | null) => void;
  menu: (item: TaskItem, at: React.MouseEvent) => void;
}

const STATUS_ICONS: Record<Status, ReactNode | undefined> = { todo: <CircleDashed size={16} />, doing: <CircleDot size={16} />, done: <CircleCheck size={16} /> };

/** @param open In a window, unless there is another place for it. */
export function useTaskActions(open = editTask): TaskActions {
  const ws = useWorkspace();
  const statuses = useStatuses();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  /** One change of a task at a time: the next one has to start from its new text. */
  const run: TaskActions["run"] = async (item, work) => {
    const id = idOf(item.path, item.index);
    if (busy.has(id)) return;
    setBusy((b) => new Set(b).add(id));
    try {
      await work();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(id);
        return next;
      });
    }
  };
  const setTo = (item: TaskItem, status: Status) =>
    void run(item, async () => {
      await setStatus(ws, item, status);
      const back = backAgain(item, status);
      if (back) ws.notice(back);
    });
  const setDay: TaskActions["setDay"] = (item, day, time) => void run(item, () => changeTask(ws, item, (t) => withWhen(t, day, time)));

  const menu: TaskActions["menu"] = (item, at) => {
    at.preventDefault();
    at.stopPropagation();
    const now = new Date();
    const day = (title: string, due: string | null): MenuItem => ({ title, icon: <CalendarDays size={16} />, onClick: () => setDay(item, due) });
    ws.showMenu(
      at,
      [
        { title: "Change…", icon: <Pencil size={16} />, onClick: () => open(item) },
        { title: "Open note", icon: <FileText size={16} />, onClick: () => openTask(ws, item) },
        ...(isOn("focus") && !item.done ? [{ title: "Focus on it", icon: <Timer size={16} />, onClick: () => askForFocus(item) }] : []),
        ...(isWhole(item) ? [] : [{ title: "Make it a note", icon: <FilePlus size={16} />, onClick: () => void run(item, () => makeNote(ws, item)) }]),
        { separator: true },
        ...(isHabit(item) ? [] : statusesFor(item, statuses)).filter((s) => s.value !== item.status).map(({ value, label, colour }) => ({ title: label, icon: STATUS_ICONS[value] ?? <Dot colour={colour} />, onClick: () => setTo(item, value) })),
        { separator: true },
        day("Today", isoDay(now)),
        day("Tomorrow", isoDay(addDays(now, 1))),
        day("Next week", isoDay(addDays(now, 7))),
        ...(item.task.due ? [day("No day", null)] : []),
        { separator: true },
        ...PRIORITIES.filter((p) => p.value !== (item.task.priority ?? "none")).map(({ value, label }) => ({
          title: value === "none" ? "No priority" : `${label} priority`,
          icon: <Flag size={16} className={`task-flag is-${value}`} />,
          onClick: () => void run(item, () => changeTask(ws, item, (t) => ({ ...t, priority: priorityOf(value) }))),
        })),
        { separator: true },
        { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void deleteTask(ws, item, (work) => run(item, work)) },
      ],
      item.title,
    );
  };

  return {
    open,
    isBusy: (item) => busy.has(idOf(item.path, item.index)),
    run,
    tick: (item) => setTo(item, item.done ? "todo" : "done"),
    setDay,
    menu,
  };
}
