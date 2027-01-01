// The focus timer: some time for one task, then a break. It only knows when things end, and not how much is left, so it is also
// right after a reload, or when the device was asleep.

import type { ReminderItem } from "@/lib/api";

const MINUTE = 60_000;

export interface FocusTask {
  path: string;
  index: number;
  /** As it is in the note: see findTask. */
  text: string;
  title: string;
}
export interface Timer {
  vaultId: string;
  task: FocusTask;
  /** How long to work, and to rest after it. No rest is 0. */
  minutes: number;
  rest: number;
  phase: "focus" | "break" | "over";
  /** When this phase ends, in milliseconds. */
  endsAt: number;
  /** What is left while it stands still. */
  left: number | null;
}
/** Time that is not in the note yet. It waits here when the note cannot be written now, or another vault is open. */
export interface Worked {
  vaultId: string;
  task: FocusTask;
  minutes: number;
  isDone: boolean;
}
export interface Focus {
  timer: Timer | null;
  worked: Worked[];
}

export const startTimer = (vaultId: string, task: FocusTask, minutes: number, rest: number, now: number): Timer => ({ vaultId, task, minutes, rest, phase: "focus", endsAt: now + minutes * MINUTE, left: null });

export const leftOf = ({ endsAt, left }: Timer, now: number) => left ?? Math.max(0, endsAt - now);
/** "24:59" */
export function clockOf(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What has ended by now. The same object when nothing has. */
export function advance(focus: Focus, now: number): Focus {
  const { timer, worked } = focus;
  if (!timer || timer.phase === "over" || timer.left !== null || timer.endsAt > now) return focus;
  if (timer.phase === "break" || !timer.rest) return { timer: { ...timer, phase: "over" }, worked: timer.phase === "focus" ? add(worked, timer, timer.minutes) : worked };
  // The break can be over by now, too.
  return advance({ timer: { ...timer, phase: "break", endsAt: timer.endsAt + timer.rest * MINUTE }, worked: add(worked, timer, timer.minutes) }, now);
}

function add(worked: Worked[], { vaultId, task }: Timer, minutes: number, isDone = false): Worked[] {
  return minutes || isDone ? [...worked, { vaultId, task, minutes, isDone }] : worked;
}

export const pause = (timer: Timer, now: number): Timer => (timer.phase === "over" || timer.left !== null ? timer : { ...timer, left: leftOf(timer, now) });
export const resume = (timer: Timer, now: number): Timer => (timer.left === null ? timer : { ...timer, endsAt: now + timer.left, left: null });
export const longer = (timer: Timer, minutes: number): Timer =>
  timer.phase === "focus" ? { ...timer, minutes: timer.minutes + minutes, endsAt: timer.endsAt + minutes * MINUTE, left: timer.left === null ? null : timer.left + minutes * MINUTE } : timer;
/** Ends it now. What was worked until now counts. */
export function stop({ timer, worked }: Focus, now: number, isDone = false): Focus {
  if (!timer) return { timer, worked };
  const minutes = timer.phase === "focus" ? Math.round(timer.minutes - leftOf(timer, now) / MINUTE) : 0;
  return { timer: null, worked: add(worked, timer, minutes, isDone) };
}

/** For the server, which also reaches a phone that is locked. */
export function focusReminders(timer: Timer | null, vaultId: string): ReminderItem[] {
  if (!timer || timer.vaultId !== vaultId || timer.left !== null || timer.phase === "over") return [];
  const { task, endsAt, rest, phase } = timer;
  const feature = "focus" as const;
  const over = { title: `The break is over: ${task.title}`, path: task.path, feature };
  if (phase === "break") return [{ at: endsAt, ...over }];
  return [{ at: endsAt, title: `${rest ? "Time for a break" : "Time is up"}: ${task.title}`, path: task.path, feature }, ...(rest ? [{ at: endsAt + rest * MINUTE, ...over }] : [])];
}
