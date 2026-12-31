// How the pages with the tasks and with the habits are looked at, on this device. Each tile has its own way; a new one starts like the last.

import { useEffect } from "react";
import type { Span } from "@/lib/calendar/hours";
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
interface Kept<T> {
  /** The way that was chosen last. */
  last: T;
  /** By the id of the tile, the newest at the end. */
  tiles: Record<string, T>;
}
/** Tiles that were closed are forgotten after a while. */
const MOST_TILES = 20;

export function createLook<T extends Look>(storageKey: string, first: T) {
  const read = (): Kept<T> => {
    try {
      const { tiles = {}, ...last } = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<T> & { tiles?: Record<string, T> };
      return { last: { ...first, ...last }, tiles };
    } catch {
      return { last: first, tiles: {} };
    }
  };
  const store = createStore<Kept<T> | null>(null);
  /** Read when it is first needed: the pages are built without a browser. */
  const now = () => store.get() ?? read();
  const of = ({ last, tiles }: Kept<T>, tile: string): T => ({ ...last, ...(Object.hasOwn(tiles, tile) && tiles[tile]) });
  const keep = (tile: string, look: T, last: T) => {
    const others = Object.entries(now().tiles).filter(([id]) => id !== tile);
    const next = { last, tiles: Object.fromEntries([...others, [tile, look]].slice(-MOST_TILES)) };
    store.set(next);
    localStorage.setItem(storageKey, JSON.stringify({ ...last, tiles: next.tiles }));
  };
  return {
    use: (tile: string): T => {
      const kept = store.use() ?? now();
      // From now on, what is chosen in another tile does not change this one.
      useEffect(() => {
        if (!Object.hasOwn(now().tiles, tile)) keep(tile, now().last, now().last);
      }, [tile]);
      return of(kept, tile);
    },
    get: (tile: string) => of(now(), tile),
    set: (tile: string, change: Partial<T>) => {
      const next = { ...of(now(), tile), ...change };
      keep(tile, next, next);
    },
  };
}

/** @property by The columns of the board. @property span How much the calendar shows. */
export const tasksLook = createLook<Look & { by: BoardBy; span: Span }>("notesvault.tasks", { kind: "list", by: "status", span: "month", place: ALL });
/** The matrix of the habits has the last seven days. */
export const habitsLook = createLook<Look>("notesvault.habits", { kind: "matrix", place: ALL_HABITS });
