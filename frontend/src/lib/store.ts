import { useSyncExternalStore } from "react";

/** A value that is outside of React, so that buttons, commands and windows in different places can share it. */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  };
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      for (const fn of listeners) fn();
    },
    use: () => useSyncExternalStore(subscribe, () => value, () => initial),
  };
}
