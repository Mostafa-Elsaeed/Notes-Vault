// What an AI is told about the vault, so that it can propose something that fits.

import type { AgentKnows } from "@/lib/api";
import { isoDay } from "@/lib/days";
import { habitDays, isDoneToday } from "@/lib/tasks/habits";
import { INBOX, listLabel, listName } from "@/lib/tasks/lists";
import { byDay, type TaskItem } from "@/lib/tasks/vault";
import type { There } from "./plan";

/** Models on the user's own computer often take far less text. */
const MOST = 150;

/** @param withContent Without it, only that there are tasks and habits: the user wants to send one note, and nothing else. */
export function agentKnows({ vault, tasks, habits, lists, routines, now }: There, withContent: boolean): AgentKnows {
  const isOpen = (item: TaskItem) => !vault.lockOf(item.path);
  const some = <T,>(all: T[] | null, line: (one: T) => string) => (withContent ? (all ?? []).slice(0, MOST).map(line) : []);
  const folders = vault.getVisibleEntries().flatMap((e) => (e.kind === "folder" && !vault.lockOf(e.path) ? [e.path] : []));
  const about = ({ title, list, task, status }: TaskItem, more = "") =>
    [title, list && listName(list) !== INBOX && `in ${listLabel(list)}`, task.due && !task.repeat && `day ${task.due}`, task.time && `at ${task.time}`, task.repeat, task.priority && `${task.priority} priority`, status !== "todo" && status, more].filter(Boolean).join(" | ");
  const open = tasks.filter((t) => !t.done && isOpen(t)).sort(byDay);
  return {
    tasks: lists && some(open, (t) => about(t)),
    habits: routines && some(habits.filter(isOpen), (h) => about(h, h.task.repeat && isDoneToday(h, habitDays(vault.cachedRead(h.path) ?? "", h.task.repeat), now) ? `done today, ${isoDay(now)}` : "not done today")),
    lists: some(lists, listName),
    routines: some(routines?.filter((r) => listName(r) !== INBOX) ?? null, listName),
    folders: some(folders, (f) => f),
  };
}
