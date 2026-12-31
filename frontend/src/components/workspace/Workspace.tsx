"use client";

import { PanelLeft, PanelRight, Terminal } from "@/components/ui/appIcons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VaultInfo } from "@/lib/api";
import { useSettings } from "@/lib/settings";
import { applyTheme } from "@/lib/theme";
import { stem } from "@/lib/vault/paths";
import { currentOrder } from "@/lib/tools";
import { shown } from "@/lib/tiles";
import { followVault } from "@/lib/vault/live";
import { VaultStore } from "@/lib/vault/VaultStore";
import { FolderLockDialog, useAutoLock } from "./FolderLock";
import { useVaultSnapshot } from "./hooks";
import { NoteView } from "./NoteView";
import { Panes } from "./Panes";
import { TabRow } from "./TabRow";
import { DeskSwitcher, focusOpened, SplitButton, TilingHelp } from "./tiling";
import { Prompt } from "./Prompt";
import { CalendarPanel } from "./Calendar";
import { CheatSheet } from "./CheatSheet";
import { useMoreCommands } from "./commands";
import { useShortcuts } from "./useShortcuts";
import { ClipDialog } from "./ClipDialog";
import { SuggestionsDialog } from "./ConnectedApps";
import { SettingsModal } from "./SettingsModal";
import type { Section } from "./settingsSections";
import { VaultSwitcher } from "./VaultSwitcher";
import { ShareDialog } from "./Sharing";
import { activeOf } from "./actionCore";
import { appCommands, pluginCommands } from "./appCommands";
import { askingWith } from "./asking";
import { fileActions } from "./fileActions";
import { pdfActions } from "./pdfActions";
import { quoteActions } from "./quoteActions";
import { sidebarResizer } from "./sidebarResizer";
import { StatusBar } from "./StatusBar";
import { tabActions } from "./tabActions";
import { useDrawers } from "./useDrawers";
import { useKeepSaved } from "./useKeepSaved";
import { useNotices } from "./useNotices";
import { usePluginHost } from "./usePluginHost";
import { useVaultLayout, withPanel } from "./useVaultLayout";
import { createSaves } from "@/lib/vault/saves";
import { entryActions } from "./entryActions";
import { ReminderKeeper } from "./Reminders";
import { MissedButton } from "./Missed";
import { EventDialogs } from "./EventDialogs";
import { TaskDialogs } from "./TaskDialogs";
import { TemplateDialogs } from "./TemplateDialogs";
import { usePullDown } from "./usePullDown";
import { foldersInUse } from "@/lib/ownFolders";
import { usePreferences } from "@/lib/preferences";
import { usePromptFollow } from "./promptOwn";
import { refreshAiStatus } from "@/lib/ai";
import { followHandwriting } from "@/lib/handwriting/reader";
import { useSuggestionLoader } from "@/lib/suggestions";
import { useShareLoader } from "@/lib/shares";
import { isOn, useFeatureLoader, useFeatures } from "@/lib/features";
import { VoicePanel } from "./Voice";
import { refreshVoiceStatus, useVoiceStatus } from "@/lib/voice/jobs";
import { Sidebar } from "./Sidebars";
import { Ribbon } from "./tools";
import { Dialog, type DialogRequest, Menu, type MenuState, Notices } from "./ui";
import { type FolderLockRequest, type Jump, type Panel, type NoteTool, type Workspace as WorkspaceApi, WorkspaceContext } from "./WorkspaceContext";

export function Workspace({
  vaultInfo,
  vaults,
  setVaults,
  email,
  isAdmin,
}: {
  vaultInfo: VaultInfo;
  vaults: VaultInfo[];
  setVaults: (vaults: VaultInfo[]) => void;
  email: string;
  isAdmin: boolean;
}) {
  const vault = useMemo(() => new VaultStore(vaultInfo.id, vaultInfo.name, foldersInUse), [vaultInfo.id, vaultInfo.name]);
  useVaultSnapshot(vault);
  useShareLoader(vault);
  useFeatureLoader();
  usePreferences(email);
  usePromptFollow(vault, email);
  const features = useFeatures();
  useEffect(() => void refreshAiStatus().catch(() => {}), [features.ai]);
  useEffect(() => void refreshVoiceStatus().catch(() => {}), [features.voice]);
  const settings = useSettings();
  const voiceOn = useVoiceStatus()?.enabled === true;
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [prompt, setPrompt] = useState<"switcher" | "commands" | null>(null);
  const pullHint = useRef<HTMLDivElement>(null);
  usePullDown(".mod-root", pullHint, isOn("pullDown", features), () => setPrompt("commands"));
  const [tilingHelp, setTilingHelp] = useState(false);
  const [clipping, setClipping] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [noteTool, setNoteTool] = useState<NoteTool | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const [folderLock, setFolderLock] = useState<FolderLockRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<false | Section>(false);
  const [settingsVault, setSettingsVault] = useState<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState("");
  const wsRef = useRef<WorkspaceApi | null>(null);

  const { notices, notice, dismiss } = useNotices();
  useSuggestionLoader(
    vault.id,
    useCallback(
      (fresh) =>
        notice(
          fresh.length === 1
            ? `${fresh[0].app} suggests ${fresh[0].action ? `"${fresh[0].path}"` : `a change to "${stem(fresh[0].path)}"`}. To review it, press the robot icon in the left sidebar.`
            : `${fresh.length} suggested changes wait for your review. Press the robot icon in the left sidebar.`,
        ),
      [notice],
    ),
  );

  const saves = useMemo(() => createSaves(vault, notice), [vault, notice]);

  const { layout, setLayout, layoutNow } = useVaultLayout(vault, saves);

  const { plugins, pluginVersion, loadError } = usePluginHost({ vault, layoutNow, wsRef, setLayout, setSettingsOpen });

  // Take over what other devices change, as it happens.
  const vaultLoaded = vault.loaded;
  const liveOn = isOn("live", features);
  const readingOn = isOn("handwritingSearch", features);
  useEffect(() => (vaultLoaded && liveOn ? followVault(vault, saves) : undefined), [vaultLoaded, liveOn, vault, saves]);
  useEffect(() => (vaultLoaded && readingOn ? followHandwriting(vault, saves) : undefined), [vaultLoaded, readingOn, vault, saves]);

  useKeepSaved(saves);

  const activeLeaf = activeOf(layout);

  const { screen, leftDrawer, rightDrawer, drawerOpen, closeDrawers } = useDrawers({ layout, setLayout, activeLeaf, goBack: () => ws.navigate(activeLeaf.id, -1) });

  // ---------- actions ----------

  const base: WorkspaceApi = useMemo(() => {
    const activePath = () => activeOf(layoutNow())?.path ?? null;
    const report = (error: unknown) => notice((error as Error).message);
    const core = { vault, saves, notice, report, layout, layoutNow, setLayout };
    const ask = askingWith(setDialog);
    const tabs = tabActions({ ...core, setJump, takeNotes: (from) => api.takeNotes(from) });
    const files = fileActions({ ...core, ...ask, activePath, openFile: tabs.openFile, openBeside: tabs.openBeside });
    const showPanel = (panel: Panel) => setLayout((l) => withPanel(l, panel));

    const api: WorkspaceApi = {
      vault,
      plugins,
      vaults,
      setVaults,
      email,
      isAdmin,
      layout,
      setLayout,
      activeLeaf,
      saves,
      commands: [...appCommands({ ...core, ws: () => api, activePath, isAdmin, features, voiceOn, showPanel, setPrompt, setSettingsOpen, setClipping, setReviewing, setNoteTool, setTilingHelp }), ...pluginCommands(plugins)],
      panes: shown(layout),
      jump,
      ...tabs,
      ...quoteActions({ ...core, ...ask, openBeside: tabs.openBeside }),
      ...files,
      ...entryActions({ vault, saves, notice, renameTo: files.renameTo, ...ask }),
      ...pdfActions({ vault, saves, notice, askText: ask.askText, features }),
      setFolderLock,
      noteTool,
      setNoteTool,
      showSearch: (query) => {
        setSearchQuery(query);
        showPanel("search");
      },
      notice,
      showMenu: (event, items, title) => setMenu({ x: event.clientX, y: event.clientY, items, title }),
      ...ask,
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
  }, [vault, vaults, email, isAdmin, layout, setLayout, activeLeaf, saves, notice, plugins, pluginVersion, noteTool, jump, settings.tools, settings.chatPlace, voiceOn, features]);

  const ws = useMoreCommands(base, withPanel);
  useEffect(() => {
    wsRef.current = ws;
  }, [ws]);

  useAutoLock(vault.hasOpenFolders(), () => vault.openFolders().forEach((f) => void ws.lockFolder(f)));

  // Tell plugins when another note or mode is shown.
  useEffect(() => {
    plugins?.app.workspace.onActiveLeafChanged();
  }, [plugins, activeLeaf.id, activeLeaf.path, activeLeaf.mode]);

  useShortcuts(ws.commands);

  // ---------- theme ----------

  useEffect(() => {
    applyTheme(settings.theme);
    document.body.style.setProperty("--font-text-size", `${settings.fontSize}px`);
    document.body.style.setProperty("--interactive-accent", settings.accentColor);
    document.body.style.setProperty("--text-accent", settings.accentColor);
  }, [settings]);

  const startResize = sidebarResizer(layout, setLayout);
  const order = currentOrder();
  // On a small screen, only when there is something in it. A phone has it next to the open sidebar.
  const rightBar = isOn("arrangeTools", features) && (screen === "desktop" || order.rightBar.length > 0 || order.home === "right");
  const vaultSwitcher = (
    <VaultSwitcher
      onAccount={() => setSettingsOpen("account")}
      onSettings={(vaultId) => {
        setSettingsVault(vaultId);
        setSettingsOpen("vaults");
      }}
    />
  );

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
      <div
        className={`app-container${settings.readableLineLength ? " is-readable" : ""}`}
        // The status bar must not lie over the vault and the account.
        style={{ "--status-right": order.home === "right" && layout.rightOpen ? `${layout.rightWidth}px` : "0px" } as React.CSSProperties}
      >
        <div className="horizontal-main-container">
          <div className={`workspace is-${screen}${drawerOpen ? " has-drawer" : ""}`}>
            <Ribbon side="left" onClip={() => setClipping(true)} onReview={() => setReviewing(true)} />

            {/* Left sidebar */}
            {layout.leftOpen && (
              <div className="workspace-split mod-horizontal mod-sidedock mod-left-split" style={{ width: layout.leftWidth }} data-drop="left:" data-kind="panel">
                <Sidebar side="left" query={searchQuery} setQuery={setSearchQuery} />
                {order.home === "left" && vaultSwitcher}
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
                  <TabRow />
                  <DeskSwitcher />
                  <SplitButton />
                  {leftDrawer && <MissedButton isInHeader />}
                  {(!rightBar || rightDrawer) && (
                    <button
                      className="clickable-icon sidebar-toggle-button mod-right"
                      aria-label={layout.rightOpen ? "Collapse" : "Expand"}
                      onClick={() => setLayout((l) => ({ ...l, rightOpen: !l.rightOpen }))}
                    >
                      <PanelRight size={18} />
                    </button>
                  )}
                </div>
                <Panes>{(leaf) => (vault.loaded ? <NoteView leaf={leaf} /> : <div className="app-loading">Loading vault…</div>)}</Panes>
              </div>
            </div>

            {drawerOpen && <div className="drawer-backdrop" onClick={closeDrawers} aria-hidden="true" />}

            {/* Right sidebar */}
            {layout.rightOpen && (
              <div className="workspace-split mod-horizontal mod-sidedock mod-right-split" style={{ width: layout.rightWidth }} data-drop="right:" data-kind="panel">
                <div className="workspace-leaf-resize-handle" onMouseDown={startResize("right")} />
                <Sidebar side="right" query={searchQuery} setQuery={setSearchQuery} />
                {order.home === "right" && vaultSwitcher}
              </div>
            )}
            {rightBar && <Ribbon side="right" onClip={() => setClipping(true)} onReview={() => setReviewing(true)} />}
          </div>
        </div>
        <StatusBar />
      </div>

      <VoicePanel />
      <CalendarPanel />
      <EventDialogs />
      <TaskDialogs />
      {/* Also without tasks and habits: the server has to forget those that were there. */}
      {isOn("reminders", features) && <ReminderKeeper />}
      <TemplateDialogs />
      <div className="pull-hint" ref={pullHint} aria-hidden="true">
        <Terminal size={16} /> Commands
      </div>
      {prompt && (
        <Prompt
          kind={prompt}
          onClose={() => {
            setPrompt(null);
            if (prompt === "switcher") focusOpened();
          }}
        />
      )}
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
      <CheatSheet />
      {tilingHelp && <TilingHelp onClose={() => setTilingHelp(false)} />}
      {clipping && <ClipDialog onClose={() => setClipping(false)} />}
      {reviewing && <SuggestionsDialog onClose={() => setReviewing(false)} />}
      {noteTool?.kind === "share" && <ShareDialog key={noteTool.path} path={noteTool.path} onClose={() => setNoteTool(null)} />}
      {folderLock && <FolderLockDialog key={`${folderLock.kind} ${folderLock.folder}`} request={folderLock} onClose={() => setFolderLock(null)} />}
      {dialog && <Dialog request={dialog} onDone={() => setDialog(null)} />}
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      <Notices notices={notices} dismiss={dismiss} />
    </WorkspaceContext.Provider>
  );
}

