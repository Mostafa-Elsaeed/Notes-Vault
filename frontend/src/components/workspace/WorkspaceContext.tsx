"use client";

import { createContext, useContext } from "react";
import type { VaultInfo } from "@/lib/api";
import type { PluginHost } from "@/lib/plugins/PluginHost";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { Section } from "./SettingsModal";
import type { MenuItem } from "./ui";

export type ViewMode = "source" | "preview";

export interface Leaf {
  id: string;
  path: string | null;
  mode: ViewMode;
  history: (string | null)[];
  index: number;
}

export type LeftTab = "files" | "search" | "tags" | "chat";
/** A plugin view's tab is "plugin:<leaf id>". */
export type RightTab = "backlinks" | "outgoing" | "outline" | "chat" | `plugin:${string}`;

export interface Layout {
  leaves: Leaf[];
  activeId: string;
  leftOpen: boolean;
  rightOpen: boolean;
  leftTab: LeftTab;
  rightTab: RightTab;
  leftWidth: number;
  rightWidth: number;
}

export interface Command {
  id: string;
  name: string;
  hotkey?: string;
  run: () => void;
  /** For plugin commands that only apply sometimes (e.g. only in the editor). */
  available?: () => boolean;
  fromPlugin?: boolean;
}

/** Something opened on top of a note: its version slider, the share dialog or the AI dialog. */
export type NoteTool = { kind: "history" | "share" | "ai"; path: string };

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

  openFile: (path: string, options?: { newLeaf?: boolean }) => void;
  openLink: (linktext: string, sourcePath: string, newLeaf?: boolean) => Promise<void>;
  newNote: (folder?: string, options?: { newLeaf?: boolean }) => Promise<void>;
  newBoard: (folder?: string) => Promise<void>;
  newFolder: (folder?: string) => Promise<void>;
  renameEntry: (path: string) => Promise<void>;
  renameTo: (path: string, newPath: string) => Promise<boolean>;
  deleteEntry: (path: string) => Promise<void>;
  /** Asks for a folder to move an item to. */
  moveEntry: (path: string) => Promise<void>;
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

  notice: (message: string) => void;
  showMenu: (event: { clientX: number; clientY: number }, items: MenuItem[]) => void;
  askText: (title: string, value?: string, message?: string) => Promise<string | null>;
  askConfirm: (title: string, message: string, confirmText?: string) => Promise<boolean>;
  openPrompt: (kind: "switcher" | "commands") => void;
  openSettings: (section?: Section) => void;
  switchVault: (id: string) => void;
  manageVaults: () => void;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error("useWorkspace must be used inside the workspace");
  return ws;
}
