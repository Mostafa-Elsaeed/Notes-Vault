// The statuses of a vault and their order: the three that every task can have, and its own ones. They are kept in the vault, so all
// devices have the same.

import { key, validateName } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { type Colour, COLOURS, colourOf } from "./colours";
import { isOwnStatus, statusIn, type Status } from "./lines";
import { changeTaskSettings, parseTaskSettings, TASK_SETTINGS } from "./settings";

export interface StatusLook {
  value: Status;
  label: string;
  colour: Colour | "none";
}

const TODO: StatusLook = { value: "todo", label: "To do", colour: "none" };
const DONE: StatusLook = { value: "done", label: "Done", colour: "green" };
export const STATUSES: StatusLook[] = [TODO, { value: "doing", label: "Doing", colour: "blue" }, DONE];

const isSame = (a: Status, b: Status) => key(a) === key(b);
const ownLook = (value: Status): StatusLook => ({ value, label: value, colour: colourOf(value, {}) });
export const lookOfStatus = (status: Status, all: StatusLook[]): StatusLook => all.find((s) => isSame(s.value, status)) ?? ownLook(status);

/** New ones come before "Done" as long as that is the last one. */
function withNew(all: StatusLook[], look: StatusLook) {
  const at = all.at(-1)?.value === "done" ? all.length - 1 : all.length;
  return [...all.slice(0, at), look, ...all.slice(at)];
}

/** In their order. The three are always there, whatever is in the settings. */
export function readStatuses(text: string): StatusLook[] {
  const written = parseTaskSettings(text).statuses;
  const all: StatusLook[] = [];
  for (const one of Array.isArray(written) ? (written as unknown[]) : []) {
    const { name, colour } = (one ?? {}) as { name?: unknown; colour?: unknown };
    const value = typeof name === "string" ? statusIn(name) : null;
    if (!value || all.some((s) => isSame(s.value, value))) continue;
    const usual = STATUSES.find((s) => s.value === value) ?? ownLook(value);
    all.push(COLOURS.includes(colour as Colour) ? { ...usual, colour: colour as Colour } : usual);
  }
  if (!all.length) return STATUSES;
  for (const usual of STATUSES) {
    if (all.some((s) => s.value === usual.value)) continue;
    if (usual === TODO) all.unshift(usual);
    else if (usual === DONE) all.push(usual);
    else all.splice(all.findIndex((s) => s.value === "todo") + 1, 0, usual);
  }
  return all;
}
/** For places that are not drawn again when they change. */
export const statusesOf = (vault: Pick<VaultStore, "cachedRead">) => readStatuses(vault.cachedRead(TASK_SETTINGS) ?? "{}");

/** One that was only written into a task has its place, too. */
export const withUsed = (all: StatusLook[], used: Iterable<Status>): StatusLook[] =>
  [...used].reduce((found, status) => (found.some((s) => isSame(s.value, status)) ? found : withNew(found, ownLook(status))), all);

/** One that no other status has, as long as there are any. */
export const freeColour = (all: StatusLook[]): Colour => COLOURS.find((c) => !all.some((s) => s.colour === c)) ?? COLOURS[all.length % COLOURS.length];

/** What is wrong with a name, or null. @param before The one it has until now. */
export function problemWith(name: string, all: StatusLook[], before?: Status): string | null {
  const status = statusIn(name);
  if (!status) return "Write a name without quotes.";
  if (before && isSame(status, before)) return null;
  const taken = all.find((s) => isSame(s.value, status));
  return taken ? `There is a status "${taken.label}" already.` : validateName(status);
}

export const putStatus = (all: StatusLook[], look: StatusLook, before?: Status) =>
  before && all.some((s) => isSame(s.value, before)) ? all.map((s) => (isSame(s.value, before) ? look : s)) : withNew(all, look);
export const dropStatus = (all: StatusLook[], status: Status) => all.filter((s) => !isOwnStatus(s.value) || !isSame(s.value, status));
/** It takes the place of the other one, which makes room for it. */
export function moveStatus(all: StatusLook[], status: Status, place: Status) {
  const from = all.findIndex((s) => isSame(s.value, status));
  const to = all.findIndex((s) => isSame(s.value, place));
  if (from < 0 || to < 0) return all;
  const others = all.filter((_, i) => i !== from);
  return [...others.slice(0, to), all[from], ...others.slice(to)];
}

/** @param used Those that tasks have, which are kept when they are in no settings yet. */
export const changeStatuses = (vault: VaultStore, used: Status[], change: (was: StatusLook[]) => StatusLook[]) =>
  changeTaskSettings(vault, (was) => ({
    ...was,
    statuses: change(withUsed(readStatuses(JSON.stringify(was)), used)).map(({ value, colour }) => ({ name: value, ...(colour !== "none" && { colour }) })),
  }));
