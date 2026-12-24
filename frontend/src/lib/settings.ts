"use client";

import { useSyncExternalStore } from "react";

/** Which sidebar the AI chat is in. */
export type ChatPlace = "right" | "left" | "hidden";

export interface AppSettings {
  theme: "dark" | "light";
  livePreview: boolean;
  readableLineLength: boolean;
  fontSize: number;
  showInlineTitle: boolean;
  accentColor: string;
  chatPlace: ChatPlace;
}

const DEFAULTS: AppSettings = {
  theme: "dark",
  livePreview: true,
  readableLineLength: true,
  fontSize: 16,
  showInlineTitle: true,
  accentColor: "#8a5cf5",
  chatPlace: "right",
};

const STORAGE_KEY = "notesvault.settings";
const listeners = new Set<() => void>();
let current: AppSettings = DEFAULTS;
let loaded = false;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    current = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    current = DEFAULTS;
  }
}

export function getSettings() {
  load();
  return current;
}

export function updateSettings(patch: Partial<AppSettings>) {
  current = { ...getSettings(), ...patch };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  for (const fn of listeners) fn();
}

export function useSettings() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSettings,
    () => DEFAULTS,
  );
}
