"use client";

import {
  Files,
  Globe,
  MessageSquare,
  FilePlus,
  HelpCircle,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings,
  Tags,
  Terminal,
  X,
  ChevronsUpDown,
  Columns2,
  PenTool,
  Download,
  FileDown,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, type EntryStat, type VaultInfo } from "@/lib/api";
import { codeToText, formatAsCode, runInEditor } from "@/components/editor/codeFormat";
import { editorViews } from "@/lib/plugins/editors";
import { Keymap, type Hotkey } from "@/lib/plugins/obsidian";
import { PluginHost } from "@/lib/plugins/PluginHost";
import { getSettings, useSettings } from "@/lib/settings";
import { isMarkdown, isSameOrInside, join, key, parentOf, stem, validateName, basename, extension } from "@/lib/vault/paths";
import { parseLinktext } from "@/lib/vault/metadata";
import { isPdf, isSource, parsePlace } from "@/lib/cite/place";
import { placeBlock, quoteBlock } from "@/lib/cite/quote";
import { otherPane, settle, showBeside, shown } from "@/lib/split";
import { editNote } from "@/lib/voice/jobs";
import { BOARD_EXTENSION, isBoard, mergeBoards, parseBoard, writeBoard } from "@/lib/board/file";
import { followVault, saveNote } from "@/lib/vault/live";
import { mergeTexts } from "@/lib/merge";
import { inkPath, isInk } from "@/lib/pdf/files";
import { serveFonts } from "@/lib/board/load";
import { parseInk } from "@/lib/pdf/ink";
import { saveInk } from "@/lib/pdf/save";
import { SaveQueue } from "@/lib/vault/SaveQueue";
import { safeType, saveToDevice, VaultStore } from "@/lib/vault/VaultStore";
import { FileExplorer } from "./FileExplorer";
import { FolderLockDialog, useAutoLock } from "./FolderLock";
import { useVaultSnapshot } from "./hooks";
import { NoteView } from "./NoteView";
import { Panes } from "./Panes";
import { Prompt } from "./Prompt";
import { ChatView, useChatPlace } from "./ChatView";
import { ClipDialog } from "./ClipDialog";
import { SuggestionsDialog, SuggestionsRibbonButton } from "./ConnectedApps";
import { GitHubRibbonButton, runGitHubSync } from "./GitHubSettings";
import { PeerRibbonButton, runPeerSync } from "./PeerButton";
import { SettingsModal, type Section } from "./SettingsModal";
import { VaultSwitcher } from "./VaultSwitcher";
import { ShareDialog } from "./Sharing";
import { usePullDown } from "./usePullDown";
import { SupertagDialog } from "./SupertagDialog";
import { useSupertagLoader, useSupertags } from "@/lib/supertags/store";
import { tabTag, tagTab } from "@/lib/supertags/tab";
import { getAiStatus, refreshAiStatus } from "@/lib/ai";
import { followHandwriting } from "@/lib/handwriting/reader";
import { useSuggestionLoader } from "@/lib/suggestions";
import { useShareLoader } from "@/lib/shares";
import { useScreen } from "@/lib/screen";
import { isOn, useFeatureLoader, useFeatures } from "@/lib/features";
import { PluginRibbon, PluginStatusBar } from "./plugins";
import { toggleRecording, VoicePanel, VoiceRibbonButton } from "./Voice";
import { refreshVoiceStatus, useVoiceStatus } from "@/lib/voice/jobs";
import { RightSidebar, SearchView, TagsView } from "./Sidebars";
import { Dialog, type DialogRequest, Menu, type MenuState, type NoticeItem, Notices } from "./ui";
import {
  type Command,
  type FolderLockRequest,
  type Jump,
  type Layout,
  type Leaf,
  type LeftTab,
  type NoteTool,
  type Workspace as WorkspaceApi,
  WorkspaceContext,
  useWorkspace,
} from "./WorkspaceContext";

const newLeaf = (path: string | null = null, mode: Leaf["mode"] = "source"): Leaf => ({
  id: Math.random().toString(36).slice(2),
  path,
  mode,
  history: [path],
  index: 0,
});

const layoutKey = (vaultId: string) => `notesvault.workspace.${vaultId}`;

function loadLayout(vaultId: string): Layout {
  const fallback = newLeaf();
  const defaults: Layout = {
    leaves: [fallback],
    activeId: fallback.id,
    leftOpen: true,
    rightOpen: true,
    leftTab: "files",
    rightTab: "backlinks",
    leftWidth: 280,
    rightWidth: 300,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey(vaultId)) ?? "null") as Layout | null;
    if (saved?.leaves?.length) return settle({ ...defaults, ...saved });
  } catch {
    /* ignore corrupt layout */
  }
  return defaults;
}

export function Workspace({
  vaultInfo,
  vaults,
  email,
  isAdmin,
}: {
  vaultInfo: VaultInfo;
  vaults: VaultInfo[];
  email: string;
  isAdmin: boolean;
}) {
  const vault = useMemo(() => new VaultStore(vaultInfo.id, vaultInfo.name), [vaultInfo.id, vaultInfo.name]);
  useVaultSnapshot(vault);
  useShareLoader(vault);
  useFeatureLoader();
  const features = useFeatures();
  const splitOn = isOn("split", features);
  useEffect(() => void refreshAiStatus().catch(() => {}), [features.ai]);
  useEffect(() => void refreshVoiceStatus().catch(() => {}), [features.voice]);
  const settings = useSettings();
  const chatPlace = useChatPlace();
  const voiceOn = useVoiceStatus()?.enabled === true;
  const [layout, setLayoutState] = useState<Layout>(() => loadLayout(vaultInfo.id));
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [prompt, setPrompt] = useState<"switcher" | "commands" | null>(null);
  const pullHint = useRef<HTMLDivElement>(null);
  usePullDown(".mod-root", pullHint, isOn("pullDown", features), () => setPrompt("commands"));
  const [clipping, setClipping] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [noteTool, setNoteTool] = useState<NoteTool | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const [folderLock, setFolderLock] = useState<FolderLockRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<false | Section>(false);
  const [settingsVault, setSettingsVault] = useState<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [plugins, setPlugins] = useState<PluginHost | null>(null);
  const pluginVersion = useSyncExternalStore(plugins?.subscribe ?? noSubscribe, plugins?.getSnapshot ?? zero, zero);
  const layoutRef = useRef(layout);
  const wsRef = useRef<WorkspaceApi | null>(null);

  useEffect(() => {
    layoutRef.current = layout;
    localStorage.setItem(layoutKey(vaultInfo.id), JSON.stringify(layout));
  }, [layout, vaultInfo.id]);

  const notice = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setNotices((n) => [...n, { id, message }]);
    setTimeout(() => setNotices((n) => n.filter((x) => x.id !== id)), 5000);
  }, []);

  useSupertagLoader(vault, notice);
  const supertags = useSupertags(vault);
  /** The tag whose fields are being changed; null for a new one, false for none. */
  const [supertagOpen, setSupertagOpen] = useState<string | null | false>(false);

  useSuggestionLoader(
    vault.id,
    useCallback(
      (fresh) =>
        notice(
          fresh.length === 1
            ? `${fresh[0].app} suggests a change to "${stem(fresh[0].path)}". To review it, press the robot icon in the left sidebar.`
            : `${fresh.length} suggested changes wait for your review. Press the robot icon in the left sidebar.`,
        ),
      [notice],
    ),
  );

  const saves = useMemo(
    () =>
      new SaveQueue(
        async (path, content) => {
          if (isInk(path)) return saveInk(vault, path, content);
          if (!isBoard(path)) return saveNote(vault, path, content, mergeTexts);
          try {
            return await vault.modify(path, content);
          } catch (error) {
            if (!(error instanceof ApiError && error.status === 409 && vault.exists(path))) throw error;
            // Two devices wrote on the same whiteboard: keep the lines of both.
            const base = parseBoard(vault.cachedRead(path) ?? "");
            const theirs = parseBoard(await vault.refresh(path));
            return vault.modify(path, writeBoard(mergeBoards(base, parseBoard(content), theirs)));
          }
        },
        (path, error) =>
          notice(
            error instanceof ApiError && error.status === 409
              ? `"${stem(path)}" was changed somewhere else. Reload the page to get the latest version.`
              : `Could not save "${stem(path)}": ${(error as Error).message}`,
          ),
      ),
    [vault, notice],
  );

  const setLayout = useCallback((update: (l: Layout) => Layout) => setLayoutState((l) => settle(update(l))), []);

  // Load the vault, then the community plugins it has turned on.
  useEffect(() => {
    let cancelled = false;
    let host: PluginHost | null = null;
    const current = () => {
      const l = layoutRef.current;
      return l.leaves.find((x) => x.id === l.activeId) ?? l.leaves[0];
    };
    vault.load().then(
      () => {
        if (cancelled) return;
        host = new PluginHost({
          vault,
          activePath: () => (tabTag(current()?.path) === null ? (current()?.path ?? null) : null),
          activeLeafId: () => layoutRef.current.activeId,
          activeMode: () => current()?.mode ?? "source",
          activeEditorView: () => (current()?.mode === "source" ? (editorViews.get(layoutRef.current.activeId) ?? null) : null),
          openFile: (path, newLeaf) => wsRef.current?.openFile(path, { newLeaf }),
          openLink: (linktext, sourcePath, newLeaf) => wsRef.current?.openLink(linktext, sourcePath, newLeaf) ?? Promise.resolve(),
          setMode: (mode) => wsRef.current?.setMode(layoutRef.current.activeId, mode),
          openSettings: (tabId) => setSettingsOpen(tabId ? `plugin:${tabId}` : "plugins"),
          closeSettings: () => setSettingsOpen(false),
          appCommands: () => (wsRef.current?.commands ?? []).filter((c) => !c.fromPlugin),
          revealSidebar: (leafId) =>
            setLayout((l) => ({ ...l, rightOpen: true, rightTab: leafId ? `plugin:${leafId}` : l.rightTab })),
        });
        setPlugins(host);
        if (isOn("plugins")) host.start().catch((e) => console.error("Community plugins failed to start", e));
      },
      (e) => setLoadError(e.message),
    );
    return () => {
      cancelled = true;
      host?.dispose();
      vault.dispose();
    };
  }, [vault, setLayout]);

  // Take over what other devices change, as it happens.
  const vaultLoaded = vault.loaded;
  const liveOn = isOn("live", features);
  const readingOn = isOn("handwritingSearch", features);
  useEffect(() => (vaultLoaded && liveOn ? followVault(vault, saves) : undefined), [vaultLoaded, liveOn, vault, saves]);
  useEffect(() => (vaultLoaded && readingOn ? followHandwriting(vault, saves) : undefined), [vaultLoaded, readingOn, vault, saves]);

  if (!splitOn && layout.sideId) setLayoutState((l) => ({ ...l, sideId: null, mainId: null }));

  // Tabs follow their files, whoever moves them.
  useEffect(() => {
    const ref = vault.on("rename", (entry: EntryStat, from: string) => {
      saves.move(from, entry.path);
      const moved = (path: string | null) => (path && key(path) === key(from) ? entry.path : path);
      setLayout((l) => ({ ...l, leaves: l.leaves.map((leaf) => ({ ...leaf, path: moved(leaf.path), history: leaf.history.map(moved) })) }));
    });
    return () => vault.offref(ref);
  }, [vault, saves, setLayout]);

  // Don't lose the last keystrokes when the tab is closed.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (saves.hasPending()) {
        void saves.flush();
        e.preventDefault();
      }
    };
    // A phone may end an app that is out of sight without asking.
    const hidden = () => document.visibilityState === "hidden" && saves.hasPending() && void saves.flush().catch(() => {});
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [saves]);

  const activeLeaf = layout.leaves.find((l) => l.id === layout.activeId) ?? layout.leaves[0];

  // ---------- small screens: sidebars become drawers over the note ----------

  const screen = useScreen();
  const leftDrawer = screen === "phone";
  const rightDrawer = screen !== "desktop";
  const docked = useRef<{ leftOpen: boolean; rightOpen: boolean } | null>(null);
  useEffect(() => {
    // Drawers start closed. The docked state is put back when the screen grows again.
    if (screen !== "desktop") {
      setLayout((l) => {
        docked.current ??= { leftOpen: l.leftOpen, rightOpen: l.rightOpen };
        return { ...l, leftOpen: leftDrawer ? false : docked.current.leftOpen, rightOpen: false };
      });
    } else if (docked.current) {
      const restore = docked.current;
      docked.current = null;
      setLayout((l) => ({ ...l, ...restore }));
    }
  }, [screen, leftDrawer, setLayout]);
  // Opening a note on a phone closes the file drawer so the note is visible.
  const leafKey = `${activeLeaf?.id}:${activeLeaf?.path}`;
  const [shownLeaf, setShownLeaf] = useState(leafKey);
  if (shownLeaf !== leafKey) {
    setShownLeaf(leafKey);
    if (leftDrawer && layout.leftOpen) setLayoutState((l) => ({ ...l, leftOpen: false }));
  }
  const drawerOpen = (leftDrawer && layout.leftOpen) || (rightDrawer && layout.rightOpen);
  const closeDrawers = () =>
    setLayout((l) => ({ ...l, leftOpen: leftDrawer ? false : l.leftOpen, rightOpen: rightDrawer ? false : l.rightOpen }));

  // The back button of the Android app: closes what is open, or goes to the note before. If nothing is done, the app closes.
  useEffect(() => {
    const back = (e: Event) => {
      if (document.querySelector(".modal-container, .menu")) {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      } else if (drawerOpen) closeDrawers();
      else if (activeLeaf.index > 0) wsRef.current?.navigate(activeLeaf.id, -1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("notesvault:back", back);
    return () => window.removeEventListener("notesvault:back", back);
  });

  // ---------- actions ----------

  const ws: WorkspaceApi = useMemo(() => {
    const updateLeaf = (id: string, fn: (leaf: Leaf) => Leaf) =>
      setLayout((l) => ({ ...l, leaves: l.leaves.map((leaf) => (leaf.id === id ? fn(leaf) : leaf)) }));

    const openFile: WorkspaceApi["openFile"] = (path, options) => {
      const current = layoutRef.current;
      const active = current.leaves.find((l) => l.id === current.activeId) ?? current.leaves[0];
      const jumpIn = (leafId: string) => options?.to && setJump({ ...options.to, leafId, path });
      if (options?.newLeaf || !active) {
        const leaf = newLeaf(path);
        jumpIn(leaf.id);
        setLayout((l) => {
          const at = l.leaves.findIndex((x) => x.id === l.activeId) + 1;
          const leaves = [...l.leaves];
          leaves.splice(at, 0, leaf);
          return { ...l, leaves, activeId: leaf.id };
        });
        return;
      }
      jumpIn(active.id);
      if (active.path === path) return;
      updateLeaf(active.id, (leaf) => {
        const history = [...leaf.history.slice(0, leaf.index + 1), path];
        return { ...leaf, path, history, index: history.length - 1 };
      });
    };

    const openBeside: WorkspaceApi["openBeside"] = (path, from, to) => {
      const l = layoutRef.current;
      const has = (x?: Leaf) => !!x?.path && key(x.path) === key(path);
      const beside = otherPane(l, from);
      const own = l.leaves.find((x) => x.id === from);
      const leaf = has(own) ? own! : has(beside) ? beside! : (l.leaves.find((x) => x.id !== from && has(x)) ?? newLeaf(path));
      if (leaf.id !== from)
        setLayout((now) => {
          const beside = showBeside(now, from, leaf);
          return isOn("split") ? beside : { ...beside, activeId: leaf.id, sideId: null, mainId: null };
        });
      if (to) setJump({ ...to, leafId: leaf.id, path });
    };

    const noteBeside = (from: string, l = layoutRef.current) => {
      const path = otherPane(l, from)?.path;
      return path && isMarkdown(path) && vault.exists(path) && !vault.isClosed(path) ? path : null;
    };

    /** The note about a page or PDF, next to it. */
    const notesOn = async (path: string) => {
      const note = join(parentOf(path), `Notes on ${stem(path)}.md`);
      if (!vault.exists(note)) await vault.create(note, "");
      return note;
    };

    const quote: WorkspaceApi["quote"] = async (from, passage) => {
      try {
        const beside = noteBeside(from);
        const note = beside ?? (await notesOn(passage.path));
        const lock = vault.lockOf(passage.path);
        if (lock !== null && vault.lockOf(note) !== lock) {
          const text = `"${basename(passage.path)}" is in a locked folder, and "${stem(note)}" is not. The quote can be read there without the passphrase.`;
          if (!(await askConfirm("Copy out of the locked folder?", text, "Copy the quote"))) return false;
        }
        const block = quoteBlock(passage, vault.linkText(passage.path, note), stem(passage.path));
        const leaf = beside ? otherPane(layoutRef.current, from) : undefined;
        const view = leaf?.mode === "source" ? editorViews.get(leaf.id) : undefined;
        if (view) {
          const { at, insert } = placeBlock(view.state.doc.toString(), view.state.selection.main.head, block);
          view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
          // The highlight in the page comes from the saved note.
          await saves.flush(note);
        } else {
          await editNote(vault, saves, note, (text) => {
            const { at, insert } = placeBlock(text, 0, block);
            return text.slice(0, at) + insert + text.slice(at);
          });
          if (!beside) openBeside(note, from);
        }
        return true;
      } catch (error) {
        report(error);
        return false;
      }
    };

    const toggleSplit = () => {
      const l = layoutRef.current;
      if (shown(l).side) return setLayout((now) => ({ ...now, sideId: null, mainId: null }));
      const at = l.leaves.findIndex((x) => x.id === l.activeId);
      const path = l.leaves[at]?.path;
      if (path && isSource(path) && l.leaves.length === 1) return void api.takeNotes(l.activeId);
      setLayout((now) => showBeside(now, now.activeId, l.leaves[at + 1] ?? l.leaves[at - 1] ?? newLeaf()));
    };

    const askText = (title: string, value?: string, message?: string) =>
      new Promise<string | null>((resolve) =>
        setDialog({ kind: "text", title, value, message, resolve: (v) => resolve(typeof v === "string" ? v.trim() : null) }),
      );

    const askConfirm = (title: string, message: string, confirmText = "Delete") =>
      new Promise<boolean>((resolve) =>
        setDialog({ kind: "confirm", title, message, confirmText, danger: true, resolve: (v) => resolve(v === true) }),
      );

    const report = (error: unknown) => notice((error as Error).message);

    const createNote = async (folder: string, name?: string, open: { newLeaf?: boolean } = {}) => {
      const path = name ? join(folder, `${name}.md`) : vault.getAvailablePath(folder, "Untitled", "md");
      try {
        await vault.create(path, "");
        openFile(path, open);
        return path;
      } catch (error) {
        report(error);
      }
    };

    const createBoard = async (folder: string) => {
      const path = vault.getAvailablePath(folder, "Whiteboard", BOARD_EXTENSION);
      try {
        await vault.create(path, writeBoard({ elements: [], appState: {}, files: {}, paper: getSettings().board.paper }));
        openFile(path);
      } catch (error) {
        report(error);
      }
    };

    const renameTo = async (from: string, to: string) => {
      if (from === to) return true;
      try {
        await saves.flush();
        await vault.rename(from, to);
        const remap = (p: string | null) =>
          p && (p.toLowerCase() === from.toLowerCase() || p.toLowerCase().startsWith(from.toLowerCase() + "/"))
            ? to + p.slice(from.length)
            : p;
        setLayout((l) => ({
          ...l,
          leaves: l.leaves.map((leaf) => ({ ...leaf, path: remap(leaf.path), history: leaf.history.map(remap) })),
        }));
        return true;
      } catch (error) {
        report(error);
        return false;
      }
    };

    const lockFolder = async (folder: string) => {
      const inFolder = async () => {
        await saves.flush();
        return !saves.hasFailed(folder);
      };
      // Tried first while everything is still open, so nothing typed is lost when it does not work.
      if (!(await inFolder()) || !(await vault.lock(folder, inFolder))) {
        notice(`"${basename(folder)}" stays open: its last changes could not be saved.`);
      }
    };

    const commands: Command[] = [
      { id: "file-explorer:new-file", name: "Create new note", hotkey: "Ctrl + N", run: () => void createNote(parentOf(activeLeaf.path ?? "")) },
      { id: "board:new", name: "Create new whiteboard", run: () => void createBoard(parentOf(activePath() ?? "")), available: () => isOn("whiteboards", features) },
      { id: "workspace:new-tab", name: "New tab", hotkey: "Ctrl + T", run: () => api.newTab() },
      { id: "workspace:split", name: "Split view: Show two tabs or one", run: () => toggleSplit(), available: () => isOn("split", features) },
      { id: "switcher:open", name: "Quick switcher: Open quick switcher", hotkey: "Ctrl + O", run: () => setPrompt("switcher") },
      { id: "global-search:open", name: "Search: Search in all files", hotkey: "Ctrl + Shift + F", run: () => api.showSearch("") },
      { id: "markdown:toggle-preview", name: "Toggle reading view", hotkey: "Ctrl + E", run: () => toggleMode() },
      { id: "editor:format-code", name: "Code: Format as code", run: () => runInEditor(layoutRef.current.activeId, formatAsCode, notice), available: () => activeLeaf.mode === "source" && hasNote() },
      { id: "editor:unformat-code", name: "Code: Turn a code block into normal text", run: () => runInEditor(layoutRef.current.activeId, codeToText, notice), available: () => activeLeaf.mode === "source" && hasNote() },
      { id: "workspace:close", name: "Close current tab", hotkey: "Ctrl + W", run: () => api.closeLeaf(layoutRef.current.activeId) },
      { id: "app:toggle-left-sidebar", name: "Toggle left sidebar", run: () => setLayout((l) => ({ ...l, leftOpen: !l.leftOpen })) },
      { id: "app:toggle-right-sidebar", name: "Toggle right sidebar", run: () => setLayout((l) => ({ ...l, rightOpen: !l.rightOpen })) },
      { id: "app:open-settings", name: "Open settings", hotkey: "Ctrl + ,", run: () => setSettingsOpen("editor") },
      { id: "github:sync", name: "GitHub: Sync now", run: () => void runGitHubSync(api), available: () => isOn("github", features) },
      { id: "peers:sync", name: "Linked servers: Sync now", run: () => void runPeerSync(api), available: () => isAdmin && isOn("peers", features) },
      { id: "github:settings", name: "GitHub: Open sync settings", run: () => setSettingsOpen("github"), available: () => isOn("github", features) },
      { id: "workspace:edit-file-title", name: "Rename file", hotkey: "F2", run: () => activePath() && void api.renameEntry(activePath()!) },
      { id: "app:delete-file", name: "Delete current file", run: () => activePath() && void api.deleteEntry(activePath()!) },
      { id: "file-recovery:open", name: "Show version history", run: () => openTool("history"), available: () => isOn("history", features) && hasNote() },
      { id: "publish:share", name: "Share current note to web", run: () => openTool("share"), available: () => isOn("sharing", features) && hasNote() && !isPrivate() },
      { id: "ai:open", name: "AI: Summarize, rewrite, action items or tags", run: () => openTool("ai"), available: () => hasNote() && !aiOff() && !isPrivate() },
      ...(chatPlace === "hidden"
        ? []
        : [
            {
              id: "ai:chat",
              name: "AI: Open chat",
              run: () =>
                setLayout((l) => (chatPlace === "left" ? { ...l, leftOpen: true, leftTab: "chat" } : { ...l, rightOpen: true, rightTab: "chat" })),
            },
          ]),
      ...(voiceOn ? [{ id: "voice:record", name: "Voice note: Start or stop recording", run: () => void toggleRecording({ vault, notice }) }] : []),
      { id: "clipper:open", name: "Clip web page", run: () => setClipping(true), available: () => isOn("clipper", features) },
      { id: "ai:review", name: "AI: Review suggested changes", run: () => setReviewing(true), available: () => isOn("mcp", features) },
      {
        id: "folder:lock-all",
        name: "Lock all open folders",
        run: () => vault.openFolders().forEach((f) => void lockFolder(f)),
        available: () => vault.hasOpenFolders(),
      },
      { id: "app:go-back", name: "Navigate back", hotkey: "Alt + ←", run: () => api.navigate(layoutRef.current.activeId, -1) },
      { id: "app:go-forward", name: "Navigate forward", hotkey: "Alt + →", run: () => api.navigate(layoutRef.current.activeId, 1) },
      { id: "theme:toggle", name: "Toggle light/dark mode", run: () => import("@/lib/settings").then((s) => s.updateSettings({ theme: s.getSettings().theme === "dark" ? "light" : "dark" })) },
      { id: "outline:open", name: "Outline: Show outline", run: () => setLayout((l) => ({ ...l, rightOpen: true, rightTab: "outline" })) },
      { id: "backlink:open", name: "Backlinks: Show backlinks", run: () => setLayout((l) => ({ ...l, rightOpen: true, rightTab: "backlinks" })) },
      { id: "supertag:new", name: "Supertags: New supertag", run: () => setSupertagOpen(null), available: () => isOn("supertags", features) },
      ...supertags.map((s) => ({ id: `supertag:open:${s.tag}`, name: `Supertags: Open #${s.tag}`, run: () => api.openTag(s.tag) })),
      { id: "tag-pane:open", name: "Tags view: Show tags", run: () => setLayout((l) => ({ ...l, leftOpen: true, leftTab: "tags" })) },
      { id: "file-explorer:open", name: "Files: Show file explorer", run: () => setLayout((l) => ({ ...l, leftOpen: true, leftTab: "files" })) },
    ];

    const activePath = () => {
      const l = layoutRef.current;
      return (l.leaves.find((x) => x.id === l.activeId) ?? l.leaves[0])?.path ?? null;
    };

    const hasNote = () => isMarkdown(activePath() ?? "") && !vault.isClosed(activePath()!);
    const isPrivate = () => vault.lockOf(activePath() ?? "") !== null;
    const aiOff = () => getAiStatus()?.mode === "off";
    const openTool = (kind: NoteTool["kind"]) => {
      if (hasNote()) setNoteTool({ kind, path: activePath()! });
    };

    const toggleMode = () => {
      const id = layoutRef.current.activeId;
      updateLeaf(id, (leaf) => ({ ...leaf, mode: leaf.mode === "source" ? "preview" : "source" }));
    };

    const pluginCommands: Command[] = (plugins?.commands() ?? []).map((c) => ({
      id: c.id,
      name: `${c.pluginName}: ${c.name}`,
      hotkey: formatHotkey(c.hotkeys?.[0]),
      run: () => void plugins!.app.executeCommand(c.id),
      available: () => plugins!.app.isCommandAvailable(c),
      fromPlugin: true,
    }));

    const api: WorkspaceApi = {
      vault,
      plugins,
      vaults,
      email,
      isAdmin,
      layout,
      setLayout,
      activeLeaf,
      saves,
      commands: [...commands, ...pluginCommands],
      openFile,
      openBeside,
      toggleSplit,
      showBeside: (id) =>
        setLayout((l) => {
          const leaf = l.leaves.find((x) => x.id === id);
          if (!leaf) return l;
          if (id !== l.activeId) return showBeside(l, l.activeId, leaf);
          // The active tab itself goes to the second pane.
          const other = l.leaves.find((x) => x.id === l.mainId && x.id !== id) ?? l.leaves.find((x) => x.id !== id);
          return other ? showBeside(l, other.id, leaf) : l;
        }),
      panes: shown(layout),
      jump,
      // For drawing, when the ref still has the layout from before.
      noteBeside: (from) => noteBeside(from, layout),
      takeNotes: async (from) => {
        const path = layoutRef.current.leaves.find((x) => x.id === from)?.path;
        if (!path) return;
        try {
          openBeside(await notesOn(path), from);
        } catch (error) {
          report(error);
        }
      },
      quote,
      openLink: async (linktext, sourcePath, inNewLeaf) => {
        const { path } = parseLinktext(linktext);
        const dest = vault.getFirstLinkpathDest(path, sourcePath);
        const place = parsePlace(parseLinktext(linktext).subpath);
        if (dest && place && isSource(dest.path)) return openBeside(dest.path, layoutRef.current.activeId, { place });
        if (dest) return openFile(dest.path, { newLeaf: inNewLeaf });
        if (!path) return;
        // Clicking an unresolved link creates the note, like Obsidian.
        const target = extension(path) ? path : `${path}.md`;
        const problem = target.split("/").map(validateName).find(Boolean);
        if (problem) return notice(problem);
        try {
          await vault.create(target, "");
          openFile(target, { newLeaf: inNewLeaf });
        } catch (error) {
          report(error);
        }
      },
      newNote: async (folder, options) => {
        await createNote(folder ?? parentOf(activePath() ?? ""), undefined, options);
      },
      newBoard: (folder) => createBoard(folder ?? parentOf(activePath() ?? "")),
      newFolder: async (folder = "") => {
        const name = await askText("New folder name", "Untitled");
        if (!name) return;
        const problem = validateName(name);
        if (problem) return notice(problem);
        try {
          await vault.createFolder(join(folder, name));
        } catch (error) {
          report(error);
        }
      },
      renameEntry: async (path) => {
        const entry = vault.getEntry(path);
        if (!entry) return;
        const md = entry.kind === "file" && (isMarkdown(path) || isBoard(path));
        const current = md ? stem(path) : basename(path);
        const name = await askText(entry.kind === "folder" ? "Rename folder" : "Rename file", current);
        if (!name || name === current) return;
        const problem = validateName(name);
        if (problem) return notice(problem);
        await renameTo(path, join(parentOf(path), md ? `${name}.${extension(path)}` : name));
      },
      renameTo,
      deleteEntry: async (path) => {
        const entry = vault.getEntry(path);
        if (!entry) return;
        const what = entry.kind === "folder" ? `the folder "${basename(path)}" and everything in it` : `"${basename(path)}"`;
        if (!(await askConfirm("Delete file", `Are you sure you want to delete ${what}? This cannot be undone.`))) return;
        try {
          await vault.delete(path);
        } catch (error) {
          report(error);
        }
      },
      moveEntry: async (path) => {
        const folders = vault
          .getVisibleEntries()
          .filter((e) => e.kind === "folder" && !isSameOrInside(e.path, path) && !vault.isClosed(e.path))
          .map((e) => e.path)
          .sort((a, b) => a.localeCompare(b));
        const folder = await new Promise<string | null>((resolve) =>
          setDialog({
            kind: "choose",
            title: `Move "${basename(path)}" to`,
            value: parentOf(path),
            options: [{ value: "", label: "Top of the vault" }, ...folders.map((f) => ({ value: f, label: f }))],
            confirmText: "Move",
            resolve: (v) => resolve(typeof v === "string" ? v : null),
          }),
        );
        if (folder !== null && folder.toLowerCase() !== parentOf(path).toLowerCase()) await renameTo(path, join(folder, basename(path)));
      },
      copyEntry: async (path) => {
        try {
          await Promise.all([saves.flush(path), saves.flush(inkPath(path))]);
          const copy = vault.getAvailablePath(parentOf(path), `${stem(path)} copy`, extension(path));
          if (vault.getEntry(path)?.binary) await vault.writeBytes(copy, (await vault.readBytes(path)).slice().buffer);
          else await vault.create(copy, await vault.read(path));
          const ink = inkPath(path);
          if (isPdf(path) && vault.exists(ink)) await vault.create(inkPath(copy), await vault.read(ink));
        } catch (error) {
          report(error);
        }
      },
      download: async (path) => {
        try {
          await saves.flush(path);
          saveToDevice(basename(path), new Blob([(await vault.readBytes(path)).slice()], { type: safeType(path) }));
        } catch (error) {
          report(error);
        }
      },
      pdfItems: (path, getBoard) => {
        if (!isOn("pdfExport", features)) return [];
        const make = async (): Promise<File | null> => {
          let bytes: Uint8Array | null;
          let name = stem(path);
          if (isBoard(path)) {
            if (!getBoard) await saves.flush(path);
            const board = getBoard?.() ?? parseBoard(await vault.read(path));
            serveFonts();
            const { boardToPdf } = await import("@/lib/board/pdf");
            bytes = await boardToPdf(board, name);
            if (!bytes) notice("There is nothing on this board yet.");
          } else {
            const ink = inkPath(path);
            await saves.flush(ink);
            const strokes = vault.exists(ink) ? parseInk(await vault.read(ink)) : [];
            const { withInk } = await import("@/lib/pdf/export");
            bytes = await withInk(await vault.readBytes(path), strokes, (again) => askText(again ? "Wrong password. Try again" : "Password of this PDF"));
            name += " with handwriting";
          }
          return bytes && new File([bytes.slice()], `${name}.pdf`, { type: "application/pdf" });
        };
        const run = async (then: (file: File) => unknown) => {
          try {
            notice("Making the PDF…");
            const file = await make();
            if (file) await then(file);
          } catch (e) {
            notice(`The PDF could not be made: ${(e as Error).message}`);
          }
        };
        const what = isBoard(path) ? "as PDF" : "with handwriting";
        return [
          {
            title: `Download ${what}`,
            icon: <Download size={16} />,
            onClick: () =>
              void run((file) => {
                saveToDevice(file.name, file);
                notice(`Downloaded "${file.name}".`);
              }),
          },
          {
            title: isBoard(path) ? "Save as PDF in the vault" : "Save a copy with handwriting",
            icon: <FileDown size={16} />,
            onClick: () => void run(async (file) => notice(`Saved as "${(await vault.upload(parentOf(path), file)).path}".`)),
          },
        ];
      },
      setFolderLock,
      lockFolder,
      closeLeaf: (id) =>
        setLayout((l) => {
          const index = l.leaves.findIndex((x) => x.id === id);
          let leaves = l.leaves.filter((x) => x.id !== id);
          if (leaves.length === 0) leaves = [newLeaf()];
          const activeId = l.activeId === id ? leaves[Math.min(index, leaves.length - 1)].id : l.activeId;
          return { ...l, leaves, activeId };
        }),
      newTab: () => {
        const leaf = newLeaf();
        setLayout((l) => ({ ...l, leaves: [...l.leaves, leaf], activeId: leaf.id }));
      },
      noteTool,
      setNoteTool,
      setActiveLeaf: (id) => setLayout((l) => ({ ...l, activeId: id })),
      setMode: (id, mode) => updateLeaf(id, (leaf) => ({ ...leaf, mode })),
      navigate: (id, delta) =>
        updateLeaf(id, (leaf) => {
          const index = leaf.index + delta;
          if (index < 0 || index >= leaf.history.length) return leaf;
          return { ...leaf, index, path: leaf.history[index] };
        }),
      openTag: (tag, options) => openFile(tagTab(tag), options),
      editSupertag: setSupertagOpen,
      showSearch: (query) => {
        setSearchQuery(query);
        setLayout((l) => ({ ...l, leftOpen: true, leftTab: "search" }));
      },
      notice,
      showMenu: (event, items) => setMenu({ x: event.clientX, y: event.clientY, items }),
      askText,
      askConfirm,
      openPrompt: setPrompt,
      openSettings: (section = "editor") => setSettingsOpen(section),
      switchVault: (id) => {
        void saves.flush().then(() => {
          localStorage.setItem("notesvault.lastVault", id);
          location.reload();
        });
      },
      manageVaults: () => setSettingsOpen("vaults"),
    };
    return api;
    // pluginVersion: plugins added or removed commands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, vaults, email, isAdmin, layout, setLayout, activeLeaf, saves, notice, plugins, pluginVersion, noteTool, jump, chatPlace, voiceOn, supertags, features]);

  useEffect(() => {
    wsRef.current = ws;
  }, [ws]);

  useAutoLock(vault.hasOpenFolders(), () => vault.openFolders().forEach((f) => void ws.lockFolder(f)));

  // Tell plugins when another note or mode is shown.
  useEffect(() => {
    plugins?.app.workspace.onActiveLeafChanged();
  }, [plugins, activeLeaf.id, activeLeaf.path, activeLeaf.mode]);

  // ---------- hotkeys ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const run = (id: string) => {
        e.preventDefault();
        ws.commands.find((c) => c.id === id)?.run();
      };
      if (mod && !e.shiftKey && e.key.toLowerCase() === "p") return setPrompt("commands");
      if (mod && !e.shiftKey && e.key.toLowerCase() === "o") return run("switcher:open");
      if (mod && !e.shiftKey && e.key.toLowerCase() === "n") return run("file-explorer:new-file");
      if (mod && !e.shiftKey && e.key.toLowerCase() === "e") return run("markdown:toggle-preview");
      if (mod && !e.shiftKey && e.key.toLowerCase() === "w") return run("workspace:close");
      if (mod && !e.shiftKey && e.key.toLowerCase() === "t") return run("workspace:new-tab");
      if (mod && e.shiftKey && e.key.toLowerCase() === "f") return run("global-search:open");
      if (mod && e.key === ",") return run("app:open-settings");
      if (e.key === "F2") return run("workspace:edit-file-title");
      if (e.altKey && e.key === "ArrowLeft") return run("app:go-back");
      if (e.altKey && e.key === "ArrowRight") return run("app:go-forward");
      for (const c of plugins?.commands() ?? []) {
        const hit = c.hotkeys?.some((h) => h.key.toLowerCase() === e.key.toLowerCase() && Keymap.matchModifiers(e, h.modifiers));
        if (hit && plugins!.app.executeCommand(c.id)) return e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ws, plugins]);

  // ---------- theme ----------

  useEffect(() => {
    document.body.classList.toggle("theme-dark", settings.theme === "dark");
    document.body.classList.toggle("theme-light", settings.theme === "light");
    document.body.style.setProperty("--font-text-size", `${settings.fontSize}px`);
    document.body.style.setProperty("--interactive-accent", settings.accentColor);
    document.body.style.setProperty("--text-accent", settings.accentColor);
  }, [settings]);

  // ---------- sidebar resizing ----------

  const startResize = (side: "left" | "right") => (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const start = side === "left" ? layout.leftWidth : layout.rightWidth;
    const move = (ev: MouseEvent) => {
      const delta = side === "left" ? ev.clientX - startX : startX - ev.clientX;
      const width = Math.max(180, Math.min(600, start + delta));
      setLayout((l) => (side === "left" ? { ...l, leftWidth: width } : { ...l, rightWidth: width }));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("is-resizing");
    };
    document.body.classList.add("is-resizing");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const leftTabs: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
    { id: "files", label: "Files", icon: <Files size={16} /> },
    { id: "search", label: "Search", icon: <Search size={16} /> },
    { id: "tags", label: "Tags", icon: <Tags size={16} /> },
    ...(chatPlace === "left" ? [{ id: "chat" as const, label: "AI chat", icon: <MessageSquare size={16} /> }] : []),
  ];

  const leftTab = layout.leftTab === "chat" && chatPlace !== "left" ? "files" : layout.leftTab;

  if (loadError) {
    return (
      <div className="app-loading">
        <p>Could not open vault: {loadError}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </div>
    );
  }

  return (
    <WorkspaceContext.Provider value={ws}>
      <div className={`app-container${settings.readableLineLength ? " is-readable" : ""}`}>
        <div className="horizontal-main-container">
          <div className={`workspace is-${screen}${drawerOpen ? " has-drawer" : ""}`}>
            {/* Ribbon */}
            <div className="workspace-ribbon side-dock-ribbon mod-left">
              <button
                className="clickable-icon sidebar-toggle-button"
                aria-label={layout.leftOpen ? "Collapse" : "Expand"}
                onClick={() => setLayout((l) => ({ ...l, leftOpen: !l.leftOpen }))}
              >
                <PanelLeft size={18} />
              </button>
              <div className="side-dock-actions">
                <button className="clickable-icon side-dock-ribbon-action" aria-label="Open quick switcher" title="Open quick switcher" onClick={() => setPrompt("switcher")}>
                  <ChevronsUpDown size={18} />
                </button>
                <button className="clickable-icon side-dock-ribbon-action" aria-label="Create new note" title="Create new note" onClick={() => ws.newNote()}>
                  <FilePlus size={18} />
                </button>
                {isOn("whiteboards", features) && (
                  <button className="clickable-icon side-dock-ribbon-action" aria-label="Create new whiteboard" title="Create new whiteboard" onClick={() => ws.newBoard()}>
                    <PenTool size={18} />
                  </button>
                )}
                <VoiceRibbonButton />
                <button className="clickable-icon side-dock-ribbon-action" aria-label="Open command palette" title="Open command palette" onClick={() => setPrompt("commands")}>
                  <Terminal size={18} />
                </button>
                {isOn("clipper", features) && (
                  <button className="clickable-icon side-dock-ribbon-action" aria-label="Clip web page" title="Clip web page" onClick={() => setClipping(true)}>
                    <Globe size={18} />
                  </button>
                )}
                {isOn("github", features) && <GitHubRibbonButton onSetup={() => setSettingsOpen("github")} />}
                {isAdmin && isOn("peers", features) && <PeerRibbonButton onSettings={() => setSettingsOpen("admin-servers")} />}
                {isOn("mcp", features) && <SuggestionsRibbonButton onOpen={() => setReviewing(true)} />}
                <PluginRibbon />
              </div>
              <div className="side-dock-settings">
                <button className="clickable-icon side-dock-ribbon-action" aria-label="Help" title="Keyboard shortcuts: Ctrl+P commands, Ctrl+O switch file, Ctrl+N new note, Ctrl+E reading view" onClick={() => setPrompt("commands")}>
                  <HelpCircle size={18} />
                </button>
                <button className="clickable-icon side-dock-ribbon-action" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen("editor")}>
                  <Settings size={18} />
                </button>
              </div>
            </div>

            {/* Left sidebar */}
            {layout.leftOpen && (
              <div className="workspace-split mod-horizontal mod-sidedock mod-left-split" style={{ width: layout.leftWidth }}>
                <div className="workspace-tab-header-container">
                  {leftTabs.map((t) => (
                    <div
                      key={t.id}
                      className={`workspace-tab-header clickable-icon${leftTab === t.id ? " is-active" : ""}`}
                      aria-label={t.label}
                      title={t.label}
                      onClick={() => setLayout((l) => ({ ...l, leftTab: t.id }))}
                    >
                      {t.icon}
                    </div>
                  ))}
                </div>
                <div className="workspace-leaf-content sidebar-content">
                  {leftTab === "files" && <FileExplorer />}
                  {leftTab === "search" && <SearchView query={searchQuery} setQuery={setSearchQuery} />}
                  {leftTab === "tags" && <TagsView />}
                  {leftTab === "chat" && <ChatView />}
                </div>
                <VaultSwitcher
                  onAccount={() => setSettingsOpen("account")}
                  onSettings={(vaultId) => {
                    setSettingsVault(vaultId);
                    setSettingsOpen("vaults");
                  }}
                />
                <div className="workspace-leaf-resize-handle" onMouseDown={startResize("left")} />
              </div>
            )}

            {/* Root split: tabs + note */}
            <div className="workspace-split mod-vertical mod-root">
              <div className="workspace-tabs mod-top">
                <div className="workspace-tab-header-container">
                  {leftDrawer && (
                    <button
                      className="clickable-icon sidebar-toggle-button mod-left"
                      aria-label="Open sidebar"
                      onClick={() => setLayout((l) => ({ ...l, leftOpen: true }))}
                    >
                      <PanelLeft size={18} />
                    </button>
                  )}
                  <div className="workspace-tab-header-container-inner">
                    {layout.leaves.map((leaf) => (
                      <div
                        key={leaf.id}
                        className={`workspace-tab-header tappable${leaf.id === activeLeaf.id ? " is-active mod-active" : leaf.id === ws.panes.main || leaf.id === ws.panes.side ? " is-beside" : ""}`}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          ws.showMenu(e, [
                            ...(splitOn ? [{ title: "Show beside", icon: <Columns2 size={16} />, onClick: () => ws.showBeside(leaf.id) }] : []),
                            { title: "Close", icon: <X size={16} />, onClick: () => ws.closeLeaf(leaf.id) },
                          ]);
                        }}
                        onClick={() => ws.setActiveLeaf(leaf.id)}
                        onAuxClick={(e) => e.button === 1 && ws.closeLeaf(leaf.id)}
                        title={tabTag(leaf.path) !== null ? `#${tabTag(leaf.path)}` : (leaf.path ?? "New tab")}
                      >
                        <div className="workspace-tab-header-inner">
                          <div className="workspace-tab-header-inner-title">
                            {tabTag(leaf.path) !== null ? `#${tabTag(leaf.path)}` : leaf.path ? (isMarkdown(leaf.path) || isBoard(leaf.path) ? stem(leaf.path) : basename(leaf.path)) : "New tab"}
                          </div>
                          <div
                            className="workspace-tab-header-inner-close-button"
                            aria-label="Close"
                            onClick={(e) => {
                              e.stopPropagation();
                              ws.closeLeaf(leaf.id);
                            }}
                          >
                            <X size={14} />
                          </div>
                        </div>
                      </div>
                    ))}
                    <button className="clickable-icon workspace-tab-header-new-tab" aria-label="New tab" onClick={() => ws.newTab()}>
                      <Plus size={16} />
                    </button>
                  </div>
                  <div className="workspace-tab-header-spacer" />
                  {splitOn && <SplitButton />}
                  <button
                    className="clickable-icon sidebar-toggle-button mod-right"
                    aria-label={layout.rightOpen ? "Collapse" : "Expand"}
                    onClick={() => setLayout((l) => ({ ...l, rightOpen: !l.rightOpen }))}
                  >
                    <PanelRight size={18} />
                  </button>
                </div>
                <Panes>{(leaf) => (vault.loaded ? <NoteView leaf={leaf} /> : <div className="app-loading">Loading vault…</div>)}</Panes>
              </div>
            </div>

            {drawerOpen && <div className="drawer-backdrop" onClick={closeDrawers} aria-hidden="true" />}

            {/* Right sidebar */}
            {layout.rightOpen && (
              <div className="workspace-split mod-horizontal mod-sidedock mod-right-split" style={{ width: layout.rightWidth }}>
                <div className="workspace-leaf-resize-handle" onMouseDown={startResize("right")} />
                <RightSidebar />
              </div>
            )}
          </div>
        </div>
        <StatusBar />
      </div>

      <VoicePanel />
      <div className="pull-hint" ref={pullHint} aria-hidden="true">
        <Terminal size={16} /> Commands
      </div>
      {prompt && <Prompt kind={prompt} onClose={() => setPrompt(null)} />}
      {settingsOpen && (
        <SettingsModal
          initial={settingsOpen}
          vaultId={settingsVault}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsVault(undefined);
          }}
        />
      )}
      {clipping && <ClipDialog onClose={() => setClipping(false)} />}
      {reviewing && <SuggestionsDialog onClose={() => setReviewing(false)} />}
      {noteTool?.kind === "share" && <ShareDialog key={noteTool.path} path={noteTool.path} onClose={() => setNoteTool(null)} />}
      {supertagOpen !== false && <SupertagDialog key={supertagOpen} tag={supertagOpen} onClose={() => setSupertagOpen(false)} />}
      {folderLock && <FolderLockDialog key={`${folderLock.kind} ${folderLock.folder}`} request={folderLock} onClose={() => setFolderLock(null)} />}
      {dialog && <Dialog request={dialog} onDone={() => setDialog(null)} />}
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      <Notices notices={notices} dismiss={(id) => setNotices((n) => n.filter((x) => x.id !== id))} />
    </WorkspaceContext.Provider>
  );
}

const noSubscribe = () => () => {};
const zero = () => 0;

function formatHotkey(hotkey?: Hotkey) {
  if (!hotkey) return undefined;
  const mods = hotkey.modifiers.map((m) => (m === "Mod" ? "Ctrl" : m));
  return [...mods, hotkey.key.length === 1 ? hotkey.key.toUpperCase() : hotkey.key].join(" + ");
}

function SplitButton() {
  const { panes, toggleSplit } = useWorkspace();
  const label = panes.side ? "Show one tab" : "Show two tabs";
  return (
    <button className={`clickable-icon split-toggle${panes.side ? " is-active" : ""}`} aria-label={label} title={label} aria-pressed={!!panes.side} onClick={toggleSplit}>
      <Columns2 size={18} />
    </button>
  );
}

function StatusBar() {
  const { vault, activeLeaf, setLayout } = useWorkspace();
  useVaultSnapshot(vault);
  const path = activeLeaf.path;
  const content = path && !isBoard(path) ? vault.cachedRead(path) : undefined;
  const words = content ? (content.match(/[\p{L}\p{N}']+/gu) ?? []).length : 0;
  const backlinks = path ? vault.getBacklinks(path).length : 0;
  return (
    <div className="status-bar">
      <PluginStatusBar />
      {path && content !== undefined && (
        <>
          <div
            className="status-bar-item mod-clickable"
            onClick={() => setLayout((l) => ({ ...l, rightOpen: true, rightTab: "backlinks" }))}
          >
            {backlinks} backlink{backlinks === 1 ? "" : "s"}
          </div>
          <div className="status-bar-item">{words.toLocaleString()} words</div>
          <div className="status-bar-item">{content.length.toLocaleString()} characters</div>
          <div className="status-bar-item">{activeLeaf.mode === "source" ? "Editing" : "Reading"}</div>
        </>
      )}
    </div>
  );
}
