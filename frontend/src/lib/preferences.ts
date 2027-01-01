// The settings that a user has on all devices: own icons, shortcuts, where the tools are, the favourites of the command prompt, and what is turned off. The rest, such as the theme and the size of
// the text, stays with each device. They are still read from the settings of the device, so that they are there at once and without a network.

import { useEffect } from "react";
import { api } from "./api";
import { type AppSettings, DEFAULTS, getSettings, subscribeSettings, updateSettings } from "./settings";

const SHARED = ["tools", "chatPlace", "shortcuts", "ownIcons", "prompt", "turnedOff"] as const satisfies (keyof AppSettings)[];
type Name = (typeof SHARED)[number];

const KEY = "notesvault.preferences";
const SEND_AFTER_MS = 600;

interface State {
  /** Whose settings are on this device. */
  user: string | null;
  /** Changed here, and not on the server yet. */
  unsent: Name[];
}

function read(): State {
  try {
    const found = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<State>;
    return { user: found.user ?? null, unsent: SHARED.filter((n) => found.unsent?.includes(n)) };
  } catch {
    return { user: null, unsent: [] };
  }
}
const write = (state: State) => localStorage.setItem(KEY, JSON.stringify(state));

/** Null for the usual one, so that going back to it reaches the other devices, too. */
const valueOf = (name: Name) => {
  const value = getSettings()[name];
  return value === undefined || value === DEFAULTS[name] ? null : value;
};
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Keeps the settings of this device and those of the user the same. @returns A function that ends it, and one to look for news. */
export function followPreferences(user: string) {
  const known = new Map<Name, unknown>();
  const remember = () => SHARED.forEach((n) => known.set(n, valueOf(n)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isOver = false;

  const send = async () => {
    for (const name of read().unsent) {
      const value = valueOf(name);
      await api.preferences.set(name, value);
      // It can have changed again in the meantime.
      if (isSame(value, valueOf(name))) write({ ...read(), unsent: read().unsent.filter((n) => n !== name) });
    }
  };
  /** What could not be sent is sent the next time. */
  const load = async () => {
    try {
      if (read().user === user) await send();
      const found = await api.preferences.get();
      if (isOver) return;
      const { user: before, unsent } = read();
      const isOther = before !== null && before !== user;
      const patch: Partial<Record<Name, unknown>> = {};
      const own: Name[] = [];
      for (const name of SHARED) {
        if (!isOther && unsent.includes(name)) continue;
        if (Object.hasOwn(found, name)) patch[name] = found[name] ?? DEFAULTS[name];
        // Whoever used this browser before had other settings.
        else if (isOther) patch[name] = DEFAULTS[name];
        else if (valueOf(name) !== null) own.push(name);
      }
      const changed = Object.entries(patch).filter(([name, value]) => !isSame(value, getSettings()[name as Name]));
      write({ user, unsent: isOther ? [] : [...new Set([...unsent, ...own])] });
      if (changed.length) {
        for (const [name, value] of changed) known.set(name as Name, value === DEFAULTS[name as Name] ? null : value);
        updateSettings(Object.fromEntries(changed) as Partial<AppSettings>);
      }
      if (own.length) await send();
    } catch {
      /* the server cannot be reached, or is older than this */
    }
  };

  remember();
  const end = subscribeSettings(() => {
    const changed = SHARED.filter((n) => !isSame(known.get(n), valueOf(n)));
    if (!changed.length) return;
    remember();
    write({ ...read(), unsent: [...new Set([...read().unsent, ...changed])] });
    clearTimeout(timer);
    timer = setTimeout(() => void send().catch(() => {}), SEND_AFTER_MS);
  });
  return {
    load,
    stop: () => {
      isOver = true;
      clearTimeout(timer);
      end();
    },
  };
}

/** Looks again whenever the app comes back to the front. */
export function usePreferences(user: string) {
  useEffect(() => {
    const following = followPreferences(user);
    const look = () => document.visibilityState === "visible" && void following.load();
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      following.stop();
    };
  }, [user]);
}
