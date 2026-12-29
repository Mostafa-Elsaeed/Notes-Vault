// The timer of this browser. All its tabs share it, and it goes on after a reload.

import { createStore } from "@/lib/store";
import type { TaskItem } from "@/lib/tasks/vault";
import { advance, type Focus } from "./timer";

const KEY = "notesvault.focus";
const LENGTHS = "notesvault.focus.lengths";
const JUST_NOW_MS = 90_000;
const NONE: Focus = { timer: null, worked: [] };

function parse<T>(key: string, none: T): T {
  try {
    return { ...none, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<T>) };
  } catch {
    return none;
  }
}

const store = createStore<Focus>(NONE);
export const useFocus = store.use;
export const focusNow = store.get;
/** The time that the panel shows. It moves on with every second, and at once when something is changed. */
const clock = createStore(0);
export const useClock = clock.use;

/** The question for how long to work, and on what. Without a task, that is asked, too. */
const question = createStore<{ item: TaskItem | null } | null>(null);
export const useFocusQuestion = question.use;
export const askForFocus = (item: TaskItem | null) => question.set({ item });
export const closeFocusQuestion = () => question.set(null);

/** Follows the other tabs. @returns A function that stops it. */
export function followFocus() {
  const read = (e?: StorageEvent) => {
    if (e && e.key !== KEY && e.key !== null) return;
    clock.set(Date.now());
    store.set(parse(KEY, NONE));
  };
  read();
  window.addEventListener("storage", read);
  return () => window.removeEventListener("storage", read);
}

/** Always from what is stored: another tab can have changed it just now. */
export function changeFocus(change: (focus: Focus) => Focus): { before: Focus; after: Focus } {
  const before = parse(KEY, NONE);
  const after = change(before);
  if (after !== before) {
    if (after.timer || after.worked.length) localStorage.setItem(KEY, JSON.stringify(after));
    else localStorage.removeItem(KEY);
    clock.set(Date.now());
    store.set(after);
  }
  return { before, after };
}
/** One tab at a time, so that no time is counted twice. Browsers without locks have to do without. */
export const inTurn = <T>(work: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(KEY, work) as Promise<T> : work());

/** Called every second. @returns When something has ended just now, and not while the device was asleep. */
export async function tick(): Promise<boolean> {
  clock.set(Date.now());
  if (advance(store.get(), Date.now()) === store.get()) return false;
  const { before, after } = await inTurn(async () => changeFocus((f) => advance(f, Date.now())));
  return before !== after && Date.now() - before.timer!.endsAt < JUST_NOW_MS;
}

/** Whoever uses this browser next must not see it. */
export function forgetFocus() {
  localStorage.removeItem(KEY);
  store.set(NONE);
}

export interface Lengths {
  minutes: number;
  rest: number;
  sound: boolean;
}
export const readLengths = () => parse<Lengths>(LENGTHS, { minutes: 25, rest: 5, sound: true });
export const saveLengths = (lengths: Lengths) => localStorage.setItem(LENGTHS, JSON.stringify(lengths));
