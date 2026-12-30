"use client";

import { createContext, useContext } from "react";
import type { VaultInfo } from "@/lib/api";
import type { Passage } from "@/lib/cite/quote";
import type { Place } from "@/lib/cite/place";
import type { PluginHost } from "@/lib/plugins/PluginHost";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { Section } from "./settingsSections";
import type { Desks, Leaf } from "@/lib/tiles";
import type { BoardFile } from "@/lib/board/file";
import type { MenuItem, NoticeAction } from "./ui";

export type { Leaf };
export type ViewMode = Leaf["mode"];

/** What a sidebar can show. A plugin view is "plugin:<leaf id>". The user chooses which sidebar has it: see lib/tools.ts. */
export type Panel = "files" | "search" | "tags" | "chat" | "backlinks" | "outgoing" | "outline" | `plugin:${string}`;

export interface Layout extends Desks {
  leftOpen: boolean;
  rightOpen: boolean;
  leftTab: Panel;
  rightTab: Panel;
  leftWidth: number;
  rightWidth: number;
}

export interface Command {
  id: string;
  name: string;
  /** The keys it has from the start: see lib/shortcuts.ts. */
  keys?: string[];
  /** When its keys are for this command. Always, without it. */
  when?: () => boolean;
  whenText?: string;
  /** Goes on while the keys are held down. */
  repeats?: boolean;
  /** Can take the place of an open prompt. */
  opensPrompt?: boolean;
  run: () => void;
  /** For plugin commands that only apply sometimes (e.g. only in the editor). */
  available?: () => boolean;
  fromPlugin?: boolean;
}

/** Something opened on top of a note: its version slider, the share dialog or the AI dialog. */
export type NoteTool = { kind: "history" | "share" | "ai"; path: string };

/** Where a tab has to go to: a passage of a page or PDF, or the place in a note where a link or a task is. A new object each time. */
export interface Jump {
  leafId: string;
  path: string;
  place?: Place;
  link?: string;
  /** Which task of the note, counted from 0. */
  task?: number;
}

const handled = new WeakSet<Jump>();
export const wasTaken = (jump: Jump) => handled.has(jump);
/** Whether this is the first time to ask for this jump: going back to a tab must not move it again. */
export function takeJump(jump: Jump) {
  if (handled.has(jump)) return false;
  handled.add(jump);
  return true;
}

/** Something about a locked folder that needs its passphrase. */
export type FolderLockRequest = { kind: "add" | "unlock" | "change" | "remove"; folder: string };

export interface Workspace {
  vault: VaultStore;
  vaults: VaultInfo[];
  email: string;
  isAdmin: boolean;
  layout: Layout;
  setLayout: (update: (layout: Layout) => Layout) => void;
  activeLeaf: Leaf;
  saves: SaveQueue;
  commands: Command[];
  /** Community plugins, once the vault has loaded. */
  plugins: PluginHost | null;

  /** @param options.to Where to go in it. */
  openFile: (path: string, options?: { newLeaf?: boolean; to?: Omit<Jump, "leafId" | "path"> }) => void;
  /** Opens a file in the pane next to a tab, which stays the active one. */
  openBeside: (path: string, from: string, to?: Omit<Jump, "leafId" | "path">) => void;
  /** Shows two tabs next to each other, or only the active one again. More tiles stay, behind the active one. */
  toggleSplit: () => void;
  showBeside: (id: string) => void;
  /** The tabs on the screen. */
  panes: string[];
  jump: Jump | null;
  /** The note that quotes from a tab go to, when it is open next to it. */
  noteBeside: (from: string) => string | null;
  /** Opens a note for quotes from a tab next to it. */
  takeNotes: (from: string) => Promise<void>;
  quote: (from: string, passage: Passage) => Promise<boolean>;
  openLink: (linktext: string, sourcePath: string, newLeaf?: boolean) => Promise<void>;
  newNote: (folder?: string, options?: { newLeaf?: boolean }) => Promise<void>;
  newBoard: (folder?: string) => Promise<void>;
  newFolder: (folder?: string) => Promise<void>;
  renameEntry: (path: string) => Promise<void>;
  renameTo: (path: string, newPath: string) => Promise<boolean>;
  /** Asks first, unless the user has said yes already. True when all of them are gone. */
  deleteEntries: (paths: string[], isSure?: boolean) => Promise<boolean>;
  /** Asks for a folder to move them to. True when all of them are there. */
  moveEntries: (paths: string[]) => Promise<boolean>;
  moveInto: (paths: string[], folder: string) => Promise<boolean>;
  copyEntry: (path: string) => Promise<void>;
  download: (path: string) => Promise<void>;
  setFolderLock: (request: FolderLockRequest) => void;
  /** Locks an open folder again. */
  lockFolder: (folder: string) => Promise<void>;
  closeLeaf: (id: string) => void;
  newTab: () => void;
  noteTool: NoteTool | null;
  setNoteTool: (tool: NoteTool | null) => void;
  setActiveLeaf: (id: string) => void;
  setMode: (id: string, mode: ViewMode) => void;
  navigate: (id: string, delta: -1 | 1) => void;
  showSearch: (query: string) => void;

  notice: (message: string, action?: NoticeAction) => void;
  /** To save a whiteboard, or a PDF with what is written on it, as a PDF. `getBoard` gives what is on the screen. */
  pdfItems: (path: string, getBoard?: () => BoardFile) => MenuItem[];
  showMenu: (event: { clientX: number; clientY: number }, items: MenuItem[], title?: string) => void;
  askText: (title: string, value?: string, message?: string) => Promise<string | null>;
  askConfirm: (title: string, message: string, confirmText?: string) => Promise<boolean>;
  openPrompt: (kind: "switcher" | "commands") => void;
  openSettings: (section?: Section) => void;
  switchVault: (id: string) => void;
  /** Shows them in another order. */
  setVaults: (vaults: VaultInfo[]) => void;
  manageVaults: () => void;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error("useWorkspace must be used inside the workspace");
  return ws;
}
