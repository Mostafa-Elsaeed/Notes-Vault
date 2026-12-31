// What the command prompt knows about its user: favourites and short names, which are the same on all devices, and what was chosen on
// this one, so that it comes first the next time.

import type { Arrangement } from "@/lib/tiles";
import { isSameOrInside } from "@/lib/vault/paths";

/**
 * Commands and pages are the same in every vault; the rest belongs to one. As text: "command app:open-settings", "file <vault> Trips/Rome.md".
 * The id of a place of the tasks or the habits is in lib/tasks/places and habitPlaces.
 */
export type Known = { kind: "command" | "page"; id: string } | { kind: InVault; vault: string; id: string };
type InVault = "file" | "tasks" | "habits" | "layout";

export const keyOf = (k: Known) => ("vault" in k ? `${k.kind} ${k.vault} ${k.id}` : `${k.kind} ${k.id}`);
export function knownOf(key: string): Known | null {
  const m = /^(?:(command|page)|(file|tasks|habits|layout) (\S+)) ([^]+)$/.exec(key);
  if (!m) return null;
  return m[1] ? { kind: m[1] as "command" | "page", id: m[4] } : { kind: m[2] as InVault, vault: m[3], id: m[4] };
}

// ---------- favourites and short names ----------

export interface PromptOwn {
  /** In their order. */
  favourites: string[];
  /** A few letters for each. */
  names: Record<string, string>;
  /** Tiles that were kept with a name. */
  layouts?: SavedLayout[];
}
export interface SavedLayout extends Arrangement {
  vault: string;
  name: string;
}
export const NOTHING: PromptOwn = { favourites: [], names: {} };
const LONGEST_NAME = 20;

export const withFavourite = (own: PromptOwn, key: string, on: boolean): PromptOwn => ({ ...own, favourites: [...own.favourites.filter((k) => k !== key), ...(on ? [key] : [])] });

/** @param shown Those that can be seen: the others are of another vault, or gone. */
export function movedFavourite(own: PromptOwn, key: string, by: -1 | 1, shown: string[]): PromptOwn {
  const other = shown[shown.indexOf(key) + by];
  if (!other || !shown.includes(key)) return own;
  return { ...own, favourites: own.favourites.map((k) => (k === key ? other : k === other ? key : k)) };
}

/** As it is kept, so that "TD " and "td" are the same. */
export const shortName = (text: string) => text.trim().toLowerCase();
export function shortNameProblem(text: string): string | null {
  const name = shortName(text);
  if (/\s/.test(name)) return "A short name is one word.";
  return name.length > LONGEST_NAME ? `A short name has at most ${LONGEST_NAME} letters.` : null;
}

/** One name is for one thing: whatever had it before loses it. An empty one takes it away. */
export function withShortName(own: PromptOwn, key: string, text: string): PromptOwn {
  const name = shortName(text);
  const others = Object.entries(own.names).filter(([k, n]) => k !== key && n !== name);
  return { ...own, names: Object.fromEntries(name ? [...others, [key, name]] : others) };
}
/** The things with this name. There can be one in each vault. */
export const calledShort = (own: PromptOwn, text: string) => {
  const name = shortName(text);
  return name ? Object.keys(own.names).filter((k) => own.names[k] === name) : [];
};

const isLayout = (vault: string, name: string) => (l: SavedLayout) => l.vault === vault && l.name.toLowerCase() === name.toLowerCase();
export const layoutsIn = (own: PromptOwn, vault: string) => (own.layouts ?? []).filter((l) => l.vault === vault);
/** One with the same name is replaced. */
export function withLayout(own: PromptOwn, layout: SavedLayout): PromptOwn {
  const is = isLayout(layout.vault, layout.name);
  const layouts = own.layouts ?? [];
  return { ...own, layouts: layouts.some(is) ? layouts.map((l) => (is(l) ? layout : l)) : [...layouts, layout] };
}
/** With its place in the favourites and its short name. */
export function withoutLayout(own: PromptOwn, { vault, name }: SavedLayout): PromptOwn {
  const key = keyOf({ kind: "layout", vault, id: name });
  return { ...withShortName(withFavourite(own, key, false), key, ""), layouts: own.layouts?.filter((l) => !isLayout(vault, name)(l)) };
}

// ---------- what was chosen ----------

interface Use {
  /** When it was chosen last. */
  at: number;
  /** How often, where long ago counts less. As of `at`. */
  weight: number;
  /** The same for each text that it was found with. */
  typed: Record<string, number>;
}
export type Used = Record<string, Use>;

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const MOST_KEPT = 300;
const MOST_TYPED = 8;
const LONGEST_TYPED = 40;

const faded = (weight: number, at: number, now: number) => weight * 2 ** (-Math.max(0, now - at) / HALF_LIFE_MS);
const wordsIn = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const mostOf = <T>(entries: [string, T][], by: (value: T) => number, count: number) => Object.fromEntries(entries.sort((a, b) => by(b[1]) - by(a[1])).slice(0, count));

export function withUse(used: Used, key: string, text: string, now: number): Used {
  const before = Object.hasOwn(used, key) ? used[key] : { at: now, weight: 0, typed: {} };
  const typed: Record<string, number> = Object.fromEntries(Object.entries(before.typed).map(([t, w]) => [t, faded(w, before.at, now)]));
  const words = wordsIn(text);
  if (words && words.length <= LONGEST_TYPED) typed[words] = (Object.hasOwn(typed, words) ? typed[words] : 0) + 1;
  const use: Use = { at: now, weight: faded(before.weight, before.at, now) + 1, typed: mostOf(Object.entries(typed), (w) => w, MOST_TYPED) };
  return mostOf(Object.entries({ ...used, [key]: use }), (u) => u.at, MOST_KEPT);
}

/** The last ones first. */
export const lastUsed = (used: Used) => Object.keys(used).sort((a, b) => used[b].at - used[a].at);
export const weightOf = (used: Used, key: string, now: number) => (Object.hasOwn(used, key) ? faded(used[key].weight, used[key].at, now) : 0);

/** What was chosen for this text before, or for a longer one that starts like it, the most likely first. */
export function learned(used: Used, text: string, now: number): string[] {
  const words = wordsIn(text);
  if (!words) return [];
  return Object.entries(used)
    .map(([key, use]) => {
      const weight = Object.entries(use.typed).reduce((sum, [t, w]) => sum + (t === words ? 3 * w : t.startsWith(words) ? w : 0), 0);
      return { key, weight: faded(weight, use.at, now) };
    })
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map((x) => x.key);
}

// ---------- when something gets another name ----------

/** What was renamed. @property kind A list of tasks or of habits has its name as its id. */
export interface Renamed {
  kind: "file" | "tasks" | "habits";
  from: string;
  to: string;
}

const follow = (vault: string, { kind, from, to }: Renamed) => (key: string) => {
  const known = knownOf(key);
  return known?.kind === kind && known.vault === vault && isSameOrInside(known.id, from) ? keyOf({ ...known, id: to + known.id.slice(from.length) }) : key;
};
const mapKeys = <T>(all: Record<string, T>, to: (key: string) => string) => Object.fromEntries(Object.entries(all).map(([k, v]) => [to(k), v]));

/** The same object when nothing of it was renamed. */
export function ownAfterRename(own: PromptOwn, vault: string, renamed: Renamed): PromptOwn {
  const { kind, from, to } = renamed;
  const next = follow(vault, renamed);
  const moved = (path: string | null) => (path !== null && isSameOrInside(path, from) ? to + path.slice(from.length) : path);
  const isIn = (l: SavedLayout) => kind === "file" && l.vault === vault && l.paths.some((p) => moved(p) !== p);
  if ([...own.favourites, ...Object.keys(own.names)].every((k) => next(k) === k) && !own.layouts?.some(isIn)) return own;
  return {
    favourites: [...new Set(own.favourites.map(next))],
    names: mapKeys(own.names, next),
    ...(own.layouts && { layouts: own.layouts.map((l) => (isIn(l) ? { ...l, paths: l.paths.map(moved) } : l)) }),
  };
}
export function usedAfterRename(used: Used, vault: string, renamed: Renamed): Used {
  const next = follow(vault, renamed);
  return Object.keys(used).every((k) => next(k) === k) ? used : mapKeys(used, next);
}

// ---------- kept in the browser ----------

/** Whoever used this browser before chose other things. */
function keptFor<T>(storageKey: string, empty: T) {
  return {
    read: (user: string): T => {
      try {
        const found = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as { user?: string; used?: T };
        return found.user === user ? (found.used ?? empty) : empty;
      } catch {
        return empty;
      }
    },
    write: (user: string, used: T) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ user, used }));
      } catch {
        /* no more room: it only learns nothing new */
      }
    },
  };
}
export const usedStore = keptFor<Used>("notesvault.promptUsed", {});

/** What was typed before, the last one first. */
export const typedStore = keptFor<string[]>("notesvault.promptTyped", []);
const MOST_BEFORE = 50;
export const withTyped = (all: string[], text: string) => (text.trim() ? [text.trim(), ...all.filter((t) => t !== text.trim())].slice(0, MOST_BEFORE) : all);
