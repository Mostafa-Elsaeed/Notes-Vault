// How the pages with the tasks and with the habits are looked at, on this device.

import { createStore } from "@/lib/store";
import type { BoardBy } from "./board";
import { ALL_HABITS } from "./habitPlaces";
import { ALL } from "./places";

export type PageKind = "list" | "board" | "matrix" | "calendar";
interface Look {
  kind: PageKind;
  /** What is shown: see places.ts and habitPlaces.ts. */
  place: string;
}

function createLook<T extends Look>(key: string, first: T) {
  const read = (): T => {
    try {
      return { ...first, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<T>) };
    } catch {
      return first;
    }
  };
  const store = createStore<T | null>(null);
  /** Read when it is first needed: the pages are built without a browser. */
  const now = () => store.get() ?? read();
  return {
    use: () => store.use() ?? now(),
    set: (change: Partial<T>) => {
      const next = { ...now(), ...change };
      store.set(next);
      localStorage.setItem(key, JSON.stringify(next));
    },
  };
}

/** @property by The columns of the board. */
export const tasksLook = createLook<Look & { by: BoardBy }>("notesvault.tasks", { kind: "list", by: "status", place: ALL });
/** The matrix of the habits has the last seven days. */
export const habitsLook = createLook<Look>("notesvault.habits", { kind: "matrix", place: ALL_HABITS });
