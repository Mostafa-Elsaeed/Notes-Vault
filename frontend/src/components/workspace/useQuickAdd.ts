"use client";

// Reading and adding tasks and habits that are written in one line. For the fields for new ones, and for the command prompt.

import { useMemo } from "react";
import { dayLabel } from "@/lib/days";
import type { Preset } from "@/lib/tasks/board";
import { tagsOf } from "@/lib/tasks/format";
import { addDescribed } from "@/lib/tasks/description";
import { habitOf } from "@/lib/tasks/habits";
import { isOwnStatus } from "@/lib/tasks/lines";
import { habitList, INBOX, listCalled, listName } from "@/lib/tasks/lists";
import { parseQuick, type Quick } from "@/lib/tasks/quick";
import { listNames, type NewTask } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { type AddPill, HABIT_PILLS } from "./addPills";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

/** The lists of the tasks, or those of the habits. */
export function useLists(ofHabits = false) {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  const folders = useTaskFolders(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the files of the vault
  return useMemo(() => listNames(vault, ofHabits), [vault, snapshot, folders, ofHabits]);
}

export const withTag = (title: string, tag?: string) => (!title || !tag || tagsOf(title).some((t) => key(t) === key(tag)) ? title : `${title} #${tag}`);

/** Something else than a task that is written the same way. */
export interface AddKind {
  /** What it is called: "habit". */
  name: string;
  /** What the empty field asks. */
  question: string;
  /** The buttons that make sense for it. */
  pills: AddPill[];
  /** Written in a list of the habits, and not of the tasks. */
  ofHabits: boolean;
  read: (quick: Quick, lists: string[]) => { list: string; task: NewTask };
}

/** @param start What a habit gets when it is not written. */
export const habitKind = (start: { list?: string; time?: string; area?: string } = {}): AddKind => ({
  name: "habit",
  question: "What do you want to do regularly?",
  pills: HABIT_PILLS,
  ofHabits: true,
  read: (quick, lists) => {
    const task = habitOf(quick, "every day", start.time ?? null);
    return { list: quick.list ? listCalled(quick.list, lists, true) : (start.list ?? habitList(INBOX)), task: { ...task, body: withTag(task.body, start.area) } };
  },
});

export function useQuickAdd(as?: AddKind, preset: Preset = {}) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const lists = useLists(as?.ofHabits);
  // To be in no routine is not a routine to choose.
  const names = useMemo(() => lists.filter((l) => l !== habitList(INBOX)).map(listName), [lists]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const tags = useMemo(() => vault.getTags().map(([tag]) => tag.replace(/^#/, "")), [vault, snapshot]);
  const statuses = useStatuses();
  const own = useMemo(() => statuses.map((s) => s.value).filter(isOwnStatus), [statuses]);

  const read = (text: string, skipDate = false) => parseQuick(text, new Date(), { skipDate, lists: names, statuses: own });

  /** What a task will be: written, or else from the place it is added at. */
  const resolve = (q: Quick): { list: string; task: NewTask } =>
    as?.read(q, lists) ?? {
      list: q.list ? listCalled(q.list, lists) : (preset.list ?? INBOX),
      task: { body: withTag(q.title, preset.tag), due: q.due ?? preset.day ?? null, time: q.time, remind: q.remind, repeat: q.repeat, priority: q.priority ?? preset.priority ?? null, finished: null, status: q.status ?? preset.status },
    };
  /** What is wrong with the names of the lists. */
  const problemOf = (tasks: ReturnType<typeof resolve>[]) => tasks.flatMap((t) => listName(t.list).split("/")).map(validateName).find(Boolean) ?? null;

  /** Adds them, and says so. */
  const save = async (tasks: ReturnType<typeof resolve>[]) => {
    for (const t of tasks) await addDescribed(ws, t.list, t.task);
    const [{ list, task }] = tasks;
    ws.notice(tasks.length > 1 ? `Added ${tasks.length} ${as?.name ?? "task"}s.` : `Added to ${list === habitList(INBOX) ? "your habits" : listName(list)}${task.due && !as ? ` (${dayLabel(task.due)})` : ""}.`);
  };
  return { lists, names, tags, statuses, read, resolve, problemOf, save };
}
