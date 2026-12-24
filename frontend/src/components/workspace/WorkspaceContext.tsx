"use client";

import { createContext, useContext } from "react";
import type { VaultInfo } from "@/lib/api";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { MenuItem } from "./ui";

export type ViewMode = "source" | "preview";

export interface Leaf {
  id: string;
  path: string | null;
  mode: ViewMode;
  history: (string | null)[];
  index: number;
}

export type LeftTab = "files" | "search" | "tags";
export type RightTab = "backlinks" | "outgoing" | "outline";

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
}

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

  openFile: (path: string, options?: { newLeaf?: boolean }) => void;
  openLink: (linktext: string, sourcePath: string, newLeaf?: boolean) => Promise<void>;
  newNote: (folder?: string, options?: { newLeaf?: boolean }) => Promise<void>;
  newFolder: (folder?: string) => Promise<void>;
  renameEntry: (path: string) => Promise<void>;
  renameTo: (path: string, newPath: string) => Promise<boolean>;
  deleteEntry: (path: string) => Promise<void>;
  closeLeaf: (id: string) => void;
  newTab: () => void;
  setActiveLeaf: (id: string) => void;
  setMode: (id: string, mode: ViewMode) => void;
  navigate: (id: string, delta: -1 | 1) => void;
  showSearch: (query: string) => void;

  notice: (message: string) => void;
  showMenu: (event: { clientX: number; clientY: number }, items: MenuItem[]) => void;
  askText: (title: string, value?: string, message?: string) => Promise<string | null>;
  askConfirm: (title: string, message: string, confirmText?: string) => Promise<boolean>;
  openPrompt: (kind: "switcher" | "commands") => void;
  openSettings: () => void;
  switchVault: (id: string) => void;
  manageVaults: () => void;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error("useWorkspace must be used inside the workspace");
  return ws;
}
