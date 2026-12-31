"use client";

import { useSyncExternalStore } from "react";
import type { Paper } from "@/lib/board/file";
import type { FingerMode } from "@/lib/board/fingers";
import type { OwnIcons } from "@/lib/ownIcons";
import type { PromptOwn } from "@/lib/promptOwn";
import type { Shortcuts } from "@/lib/shortcuts";
import type { Theme } from "@/lib/theme";
import type { ToolOrder } from "@/lib/tools";

/** Which sidebar the AI chat is in. */
export type ChatPlace = "right" | "left" | "hidden";

/** The readable text as a note, or the whole page with its design. */
export type ClipAs = "article" | "saved" | "live";

export type BoardTool = "pen" | "highlighter" | "eraser" | "lasso" | "shapes";

/** Where the text of a recording goes. */
export type VoiceTarget = "today" | "open" | "new";

export interface VoiceSettings {
  target: VoiceTarget;
  /** Two letters, or empty to find out. */
  language: string;
  speakers: boolean;
  summarize: boolean;
}

/** How whiteboards are written on, with this device. */
export interface BoardSettings {
  pen: { color: string; width: number };
  highlighter: { color: string; width: number };
  fingers: FingerMode;
  /** For new boards */
  paper: Paper;
}

export interface AppSettings {
  theme: Theme;
  livePreview: boolean;
  readableLineLength: boolean;
  fontSize: number;
  showInlineTitle: boolean;
  /** Folders with a dot in front of their name, in the list of files. */
  showHidden: boolean;
  accentColor: string;
  chatPlace: ChatPlace;
  /** Commands with other keys than at first. */
  shortcuts?: Shortcuts;
  /** Whether holding Alt shows all shortcuts. */
  cheatSheet: boolean;
  /** Once the user has moved or hidden a tool. */
  tools?: ToolOrder;
  /** Icons that the user has changed. */
  ownIcons?: OwnIcons;
  /** Favourites and short names in the command prompt. */
  prompt?: PromptOwn;
  /** Features that the user does not want: see lib/features. */
  turnedOff?: string[];
  /** Where clipped web pages go. */
  clipFolder: string;
  clipImages: boolean;
  clipAs: ClipAs;
  board: BoardSettings;
  voice: VoiceSettings;
  /** Minutes without use after which open locked folders are locked again; 0 for never. */
  lockAfter: number;
}

export const DEFAULTS: AppSettings = {
  theme: "dark",
  livePreview: true,
  readableLineLength: true,
  fontSize: 16,
  showInlineTitle: true,
  showHidden: false,
  accentColor: "#8a5cf5",
  chatPlace: "right",
  cheatSheet: true,
  clipFolder: "Clippings",
  clipImages: true,
  clipAs: "article",
  board: { pen: { color: "#1e1e1e", width: 0.8 }, highlighter: { color: "#ffd43b", width: 5 }, fingers: "move", paper: "ruled" },
  voice: { target: "today", language: "", speakers: false, summarize: true },
  lockAfter: 15,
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

export const subscribeSettings = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings, () => DEFAULTS);
