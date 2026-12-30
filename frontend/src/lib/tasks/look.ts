// How the page with the tasks is looked at, on this device.

import { createStore } from "@/lib/store";
import type { BoardBy } from "./board";
import { ALL_HABITS } from "./habitPlaces";
import { ALL } from "./places";

export type TasksKind = "list" | "board" | "matrix" | "calendar";
interface Look {
  kind: TasksKind;
  by: BoardBy;
  /** What is shown: see places.ts. */
  place: string;
}

const KEY = "notesvault.tasks";
const FIRST: Look = { kind: "list", by: "status", place: ALL };

function read(): Look {
  try {
    return { ...FIRST, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Look>) };
  } catch {
    return FIRST;
  }
}

const store = createStore<Look | null>(null);
/** Read when it is first needed: the pages are built without a browser. */
const now = () => store.get() ?? read();

export const useTasksLook = () => store.use() ?? now();
export function setTasksLook(change: Partial<Look>) {
  const next = { ...now(), ...change };
  store.set(next);
  localStorage.setItem(KEY, JSON.stringify(next));
}

/** What the page for habits shows: see habitPlaces.ts. */
const habitsPlace = createStore<string>(ALL_HABITS);
export const useHabitsPlace = habitsPlace.use;
export const setHabitsPlace = habitsPlace.set;
