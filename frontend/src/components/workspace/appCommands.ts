// The commands for the main parts of the app. Those for buttons and menus are in commands.ts.

import { codeToText, formatAsCode, runInEditor } from "@/components/editor/codeFormat";
import { getAiStatus } from "@/lib/ai";
import { isOn, type useFeatures } from "@/lib/features";
import type { PluginHost } from "@/lib/plugins/PluginHost";
import { comboOfPlugin } from "@/lib/shortcuts";
import { newLeaf } from "@/lib/tiles";
import { isMarkdown, parentOf } from "@/lib/vault/paths";
import { type ActionCore, activeOf } from "./actionCore";
import { runGitHubSync } from "./GitHubSettings";
import { runPeerSync } from "./PeerButton";
import type { Section } from "./settingsSections";
import { tilingCommands } from "./tiling";
import { toggleRecording } from "./Voice";
import type { Command, NoteTool, Panel, Workspace } from "./WorkspaceContext";

interface Options extends ActionCore, Pick<Workspace, "isAdmin" | "setNoteTool"> {
  /** Not there yet while its commands are made. */
  ws: () => Workspace;
  activePath: () => string | null;
  features: ReturnType<typeof useFeatures>;
  voiceOn: boolean;
  showPanel: (panel: Panel) => void;
  setPrompt: (kind: "switcher" | "commands") => void;
  setSettingsOpen: (section: Section) => void;
  setClipping: (open: boolean) => void;
  setReviewing: (open: boolean) => void;
  setTilingHelp: (open: boolean) => void;
}

export function appCommands(options: Options): Command[] {
  const { vault, notice, layout, layoutNow, setLayout, ws, activePath, isAdmin, features, voiceOn } = options;
  const { showPanel, setPrompt, setSettingsOpen, setClipping, setReviewing, setNoteTool, setTilingHelp } = options;
  const activeLeaf = activeOf(layout);
  const hasNote = () => isMarkdown(activePath() ?? "") && !vault.isClosed(activePath()!);
  const isPrivate = () => vault.lockOf(activePath() ?? "") !== null;
  const aiOff = () => getAiStatus()?.mode === "off";
  const openTool = (kind: NoteTool["kind"]) => {
    if (hasNote()) setNoteTool({ kind, path: activePath()! });
  };

  return [
    { id: "file-explorer:new-file", name: "Create new note", keys: ["Alt+N"], run: () => void ws().newNote(parentOf(activeLeaf.path ?? "")) },
    { id: "board:new", name: "Create new whiteboard", run: () => void ws().newBoard(), available: () => isOn("whiteboards", features) },
    { id: "workspace:new-tab", name: "New tab", keys: ["Alt+T"], run: () => ws().newTab() },
    { id: "workspace:split", name: "Split view: Show two tabs or one", run: () => ws().toggleSplit(), available: () => isOn("split", features) },
    { id: "command-palette:open", name: "Command palette: Open command palette", keys: ["Alt+P"], opensPrompt: true, run: () => setPrompt("commands") },
    { id: "switcher:open", name: "Quick switcher: Open quick switcher", keys: ["Alt+O"], opensPrompt: true, run: () => setPrompt("switcher") },
    { id: "global-search:open", name: "Search: Search in all files", keys: ["Alt+Shift+F"], run: () => ws().showSearch("") },
    { id: "editor:format-code", name: "Code: Format as code", run: () => runInEditor(layoutNow().activeId, formatAsCode, notice), available: () => activeLeaf.mode === "source" && hasNote() },
    { id: "editor:unformat-code", name: "Code: Turn a code block into normal text", run: () => runInEditor(layoutNow().activeId, codeToText, notice), available: () => activeLeaf.mode === "source" && hasNote() },
    { id: "workspace:close", name: "Close current tab", keys: ["Alt+W"], run: () => ws().closeLeaf(layoutNow().activeId) },
    { id: "app:open-settings", name: "Open settings", keys: ["Alt+,"], run: () => setSettingsOpen("editor") },
    { id: "app:arrange-tools", name: "Arrange tools and panels", run: () => setSettingsOpen("tools"), available: () => isOn("arrangeTools", features) },
    { id: "github:sync", name: "GitHub: Sync now", run: () => void runGitHubSync(ws()), available: () => isOn("github", features) },
    { id: "peers:sync", name: "Linked servers: Sync now", run: () => void runPeerSync(ws()), available: () => isAdmin && isOn("peers", features) },
    { id: "github:settings", name: "GitHub: Open sync settings", run: () => setSettingsOpen("github"), available: () => isOn("github", features) },
    { id: "workspace:edit-file-title", name: "Rename file", keys: ["F2"], run: () => activePath() && void ws().renameEntry(activePath()!) },
    { id: "app:delete-file", name: "Delete current file", run: () => activePath() && void ws().deleteEntries([activePath()!]) },
    { id: "file-recovery:open", name: "Show version history", run: () => openTool("history"), available: () => isOn("history", features) && hasNote() },
    { id: "publish:share", name: "Share current note to web", run: () => openTool("share"), available: () => isOn("sharing", features) && hasNote() && !isPrivate() },
    { id: "ai:open", name: "AI: Summarize, rewrite, action items or tags", run: () => openTool("ai"), available: () => hasNote() && !aiOff() && !isPrivate() },
    { id: "ai:chat", name: "AI: Open chat", run: () => showPanel("chat"), available: () => isOn("chat", features) && !aiOff() },
    ...(voiceOn ? [{ id: "voice:record", name: "Voice note: Start or stop recording", run: () => void toggleRecording({ vault, notice }) }] : []),
    { id: "clipper:open", name: "Clip web page", run: () => setClipping(true), available: () => isOn("clipper", features) },
    { id: "ai:review", name: "AI: Review suggested changes", run: () => setReviewing(true), available: () => isOn("mcp", features) },
    {
      id: "folder:lock-all",
      name: "Lock all open folders",
      run: () => vault.openFolders().forEach((f) => void ws().lockFolder(f)),
      available: () => vault.hasOpenFolders(),
    },
    { id: "app:go-back", name: "Navigate back", keys: ["Alt+ArrowLeft"], repeats: true, run: () => ws().navigate(layoutNow().activeId, -1) },
    { id: "app:go-forward", name: "Navigate forward", keys: ["Alt+ArrowRight"], repeats: true, run: () => ws().navigate(layoutNow().activeId, 1) },
    { id: "theme:toggle", name: "Toggle light/dark mode", run: () => import("@/lib/settings").then((s) => s.updateSettings({ theme: s.getSettings().theme === "dark" ? "light" : "dark" })) },
    { id: "outline:open", name: "Outline: Show outline", run: () => showPanel("outline") },
    { id: "backlink:open", name: "Backlinks: Show backlinks", run: () => showPanel("backlinks") },
    { id: "tag-pane:open", name: "Tags view: Show tags", run: () => showPanel("tags") },
    { id: "file-explorer:open", name: "Files: Show file explorer", run: () => showPanel("files") },
    ...tilingCommands({ layout: () => layout, setLayout, blank: newLeaf, openSwitcher: () => setPrompt("switcher"), showHelp: () => setTilingHelp(true) }),
  ];
}

export const pluginCommands = (plugins: PluginHost | null): Command[] =>
  (plugins?.commands() ?? []).map((c) => ({
    id: c.id,
    name: `${c.pluginName}: ${c.name}`,
    keys: c.hotkeys?.map(comboOfPlugin),
    run: () => void plugins!.app.executeCommand(c.id),
    available: () => plugins!.app.isCommandAvailable(c),
    fromPlugin: true,
  }));
