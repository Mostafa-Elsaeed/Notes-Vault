"use client";

// The bars at the edges, moving their tools and the panels of the sidebars around, and the settings page for that.

import {
  ArrowLeftRight,
  Bot,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  EyeOff,
  FilePlus,
  Files,
  GitBranch,
  Globe,
  HelpCircle,
  Link2,
  ListTree,
  MessageSquare,
  Mic,
  PanelLeft,
  PanelRight,
  PenTool,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Tags,
  Terminal,
  Waypoints,
} from "lucide-react";
import { useAiStatus } from "@/lib/ai";
import { isOn, useFeatures } from "@/lib/features";
import { updateSettings, useSettings } from "@/lib/settings";
import { type Bar, barOf, currentOrder, moveTool, opposite, otherSide, saveOrder, showTool, type Side, sideOf, swapSides, withPlugins } from "@/lib/tools";
import { useVoiceStatus } from "@/lib/voice/jobs";
import { SuggestionsRibbonButton } from "./ConnectedApps";
import { GitHubRibbonButton } from "./GitHubSettings";
import { PeerRibbonButton } from "./PeerButton";
import { DomSlot, PluginIcon, usePluginHost } from "./plugins";
import { useCardDrag } from "./useCardDrag";
import { Setting, Toggle } from "./ui";
import { VoiceRibbonButton } from "./Voice";
import { type Panel, useWorkspace } from "./WorkspaceContext";

interface Tool {
  label: string;
  icon: React.ReactNode;
}

const TOOLS: Record<string, [string, typeof Files]> = {
  switcher: ["Open quick switcher", ChevronsUpDown],
  note: ["Create new note", FilePlus],
  board: ["Create new whiteboard", PenTool],
  voice: ["Record a voice note", Mic],
  commands: ["Open command palette", Terminal],
  clip: ["Clip web page", Globe],
  github: ["GitHub sync", GitBranch],
  peers: ["Sync with linked servers", RefreshCw],
  suggestions: ["Review suggested changes", Bot],
  files: ["Files", Files],
  search: ["Search", Search],
  tags: ["Tags", Tags],
  backlinks: ["Backlinks", Link2],
  outgoing: ["Outgoing links", Waypoints],
  outline: ["Outline", ListTree],
  chat: ["AI chat", MessageSquare],
};

/** Only there sometimes, which the settings page has to say. */
const NOTES: Record<string, string> = {
  peers: "Shown when a server is linked.",
  suggestions: "Shown when there are any.",
};

const ribbonId = (item: { pluginId: string; title: string }) => `plugin:${item.pluginId}:${item.title}`;

/** What there is now, where it is, and how to change that. */
export function useTools() {
  const ws = useWorkspace();
  const host = usePluginHost();
  const features = useFeatures();
  const aiOff = useAiStatus()?.mode === "off";
  const voice = useVoiceStatus()?.enabled === true;
  useSettings();

  const ribbonItems = host?.app.plugins.ribbon ?? [];
  const leaves = host?.app.workspace.sidebarLeaves ?? [];
  const viewId = (leaf: (typeof leaves)[number]) => `view:${leaf.getViewState().type}`;
  const order = withPlugins(currentOrder(), ribbonItems.map(ribbonId), leaves.map(viewId));

  const off: Record<string, boolean> = {
    board: !isOn("whiteboards", features),
    voice: !voice,
    clip: !isOn("clipper", features),
    github: !isOn("github", features),
    peers: !ws.isAdmin || !isOn("peers", features),
    suggestions: !isOn("mcp", features),
    chat: aiOff || !isOn("chat", features),
  };

  /** Undefined for what is not there now, such as the view of a plugin that is turned off. */
  const find = (id: string): Tool | undefined => {
    if (TOOLS[id]) {
      const [label, Icon] = TOOLS[id];
      return off[id] ? undefined : { label, icon: <Icon size={16} /> };
    }
    const item = ribbonItems.find((r) => ribbonId(r) === id);
    if (item) return { label: item.title, icon: <Puzzle size={16} /> };
    const leaf = leaves.find((l) => viewId(l) === id);
    return leaf && { label: leaf.getDisplayText(), icon: <PluginIcon name={leaf.getIcon()} /> };
  };

  /** The tabs of a sidebar. A hidden panel has one as long as a command shows it. */
  const tabs = (side: Side): (Tool & { id: Panel; tool: string })[] =>
    order[side].flatMap((tool) => {
      const views = leaves.filter((l) => viewId(l) === tool).map((l) => ({ id: `plugin:${l.id}` as Panel, tool, label: l.getDisplayText(), icon: <PluginIcon name={l.getIcon()} /> }));
      const own = find(tool);
      const all = views.length ? views : own ? [{ ...own, id: tool as Panel, tool }] : [];
      return all.filter((t) => !order.hidden.includes(tool) || t.id === ws.layout[`${side}Tab`]);
    });

  const canArrange = isOn("arrangeTools", features);

  const move = (id: string, bar: Bar, to?: string) => {
    const next = moveTool(order, id, bar, to);
    if (next === order) return;
    const from = barOf(order, id);
    const panel = (from === "left" || from === "right") && from !== bar ? tabs(from).find((t) => t.tool === id)?.id : undefined;
    saveOrder(next);
    if (panel) ws.setLayout((l) => (bar === "left" ? { ...l, leftTab: panel } : { ...l, rightTab: panel }));
  };

  const show = (id: string, shown: boolean) => {
    saveOrder(showTool(order, id, shown));
    const side = barOf(order, id);
    if (shown || (side !== "left" && side !== "right")) return;
    const all = tabs(side);
    if (all.some((t) => t.tool === id && t.id === ws.layout[`${side}Tab`])) {
      const other = all.find((t) => t.tool !== id)?.id ?? "files";
      ws.setLayout((l) => (side === "left" ? { ...l, leftTab: other } : { ...l, rightTab: other }));
    }
  };

  const swap = () => {
    saveOrder(swapSides(order));
    ws.setLayout((l) => ({ ...l, leftTab: l.rightTab, rightTab: l.leftTab, leftOpen: l.rightOpen, rightOpen: l.leftOpen, leftWidth: l.rightWidth, rightWidth: l.leftWidth }));
  };

  const setHome = (home: Side) => saveOrder({ ...order, home });

  return { order, find, tabs, ribbonItems, canArrange, move, show, swap, setHome };
}

type Tools = ReturnType<typeof useTools>;

/** What makes an icon movable: with the mouse at once, with a finger or pen after holding it. Its menu does the same. */
export function useToolHandle({ order, canArrange, move, show, swap }: Tools) {
  const ws = useWorkspace();
  const openMenu = (id: string, at: { clientX: number; clientY: number }) => {
    const bar = barOf(order, id);
    if (!bar) return;
    const other = opposite(bar);
    const side = sideOf(other);
    const panel = other === side;
    ws.showMenu(at as React.MouseEvent, [
      {
        title: `Move to the ${side} ${panel ? "sidebar" : "bar"}`,
        icon: side === "left" ? <PanelLeft size={16} /> : <PanelRight size={16} />,
        onClick: () => {
          move(id, other);
          if (panel) ws.setLayout((l) => (side === "left" ? { ...l, leftOpen: true } : { ...l, rightOpen: true }));
        },
      },
      { title: "Hide", icon: <EyeOff size={16} />, onClick: () => show(id, false) },
      { separator: true },
      { title: "Swap left and right", icon: <ArrowLeftRight size={16} />, onClick: swap },
      { title: "Arrange tools…", icon: <SlidersHorizontal size={16} />, onClick: () => ws.openSettings("tools") },
    ]);
  };
  const drag = useCardDrag((id, target, at) => {
    const cut = target.indexOf(":");
    const to = target.slice(cut + 1);
    // Held and let go again, without a move. The browser still sends a mouse press for it, which would close the menu.
    if (to === id) return at.touch && setTimeout(() => openMenu(id, { clientX: at.x, clientY: at.y }), 60);
    move(id, target.slice(0, cut) as Bar, to || undefined);
  });

  return (id: string, bar: Bar) =>
    canArrange
      ? {
          "data-tool": id,
          "data-drop": `${bar}:${id}`,
          "data-kind": bar === "left" || bar === "right" ? "panel" : "button",
          onPointerDown: (e: React.PointerEvent<HTMLElement>) => drag(e, id),
          onContextMenu: (e: React.MouseEvent) => {
            e.preventDefault();
            openMenu(id, e);
          },
        }
      : {};
}

/** The bar at an edge: opens and closes the sidebar next to it, and has the tools the user put there. */
export function Ribbon({ side, onClip, onReview }: { side: Side; onClip: () => void; onReview: () => void }) {
  const ws = useWorkspace();
  const tools = useTools();
  const handle = useToolHandle(tools);
  const bar: Bar = `${side}Bar`;
  const left = side === "left";
  const open = left ? ws.layout.leftOpen : ws.layout.rightOpen;

  const button = (id: string, onClick: () => void) => {
    const [label, Icon] = TOOLS[id];
    return (
      <button className="clickable-icon side-dock-ribbon-action" aria-label={label} title={label} onClick={onClick}>
        <Icon size={18} />
      </button>
    );
  };
  const draw = (id: string) => {
    switch (id) {
      case "switcher":
        return button(id, () => ws.openPrompt("switcher"));
      case "note":
        return button(id, () => void ws.newNote());
      case "board":
        return button(id, () => void ws.newBoard());
      case "voice":
        return <VoiceRibbonButton />;
      case "commands":
        return button(id, () => ws.openPrompt("commands"));
      case "clip":
        return button(id, onClip);
      case "github":
        return <GitHubRibbonButton onSetup={() => ws.openSettings("github")} />;
      case "peers":
        return <PeerRibbonButton onSettings={() => ws.openSettings("admin-servers")} />;
      case "suggestions":
        return <SuggestionsRibbonButton onOpen={onReview} />;
    }
    const item = tools.ribbonItems.find((r) => ribbonId(r) === id);
    return item && <DomSlot el={item.el} />;
  };

  return (
    <div className={`workspace-ribbon side-dock-ribbon mod-${side}`} data-drop={`${bar}:`} data-kind="button">
      <button
        className="clickable-icon sidebar-toggle-button"
        aria-label={open ? "Collapse" : "Expand"}
        onClick={() => ws.setLayout((l) => (left ? { ...l, leftOpen: !l.leftOpen } : { ...l, rightOpen: !l.rightOpen }))}
      >
        {left ? <PanelLeft size={18} /> : <PanelRight size={18} />}
      </button>
      <div className="side-dock-actions">
        {tools.order[bar]
          .filter((id) => tools.find(id) && !tools.order.hidden.includes(id))
          .map((id) => (
            <div key={id} className="side-tool" {...handle(id, bar)}>
              {draw(id)}
            </div>
          ))}
      </div>
      {tools.order.home === side && (
        <div className="side-dock-settings">
          <button
            className="clickable-icon side-dock-ribbon-action"
            aria-label="Help"
            title="Keyboard shortcuts: Ctrl+P commands, Ctrl+O switch file, Ctrl+N new note, Ctrl+E reading view"
            onClick={() => ws.openPrompt("commands")}
          >
            <HelpCircle size={18} />
          </button>
          <button className="clickable-icon side-dock-ribbon-action" aria-label="Settings" title="Settings" onClick={() => ws.openSettings()}>
            <Settings size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- settings ----------

const GROUPS: { bar: Bar; title: string }[] = [
  { bar: "leftBar", title: "Bar at the left edge" },
  { bar: "rightBar", title: "Bar at the right edge" },
  { bar: "left", title: "Left sidebar" },
  { bar: "right", title: "Right sidebar" },
];

export function ToolSettings() {
  const tools = useTools();
  const { order, find, move, show, swap, setHome } = tools;
  const group = (bar: Bar, title: string) => {
    const other = otherSide(sideOf(bar));
    const place = `${other} ${bar === sideOf(bar) ? "sidebar" : "bar"}`;
    const ids = order[bar].filter(find);
    return (
      <section key={bar} aria-label={title}>
        <h3>{title}</h3>
        {ids.length === 0 && <p className="setting-item-description">Nothing is here.</p>}
        {ids.map((id, i) => {
          const { label, icon } = find(id)!;
          const shown = !order.hidden.includes(id);
          return (
            <div key={id} className={`tool-row${shown ? "" : " is-hidden"}`}>
              <span className="tool-row-icon">{icon}</span>
              <span className="tool-row-label">
                {label}
                {NOTES[id] && <small>{NOTES[id]}</small>}
              </span>
              <button className="clickable-icon" aria-label={`Move ${label} up`} title="Up" disabled={i === 0} onClick={() => move(id, bar, ids[i - 1])}>
                <ChevronUp size={18} />
              </button>
              <button className="clickable-icon" aria-label={`Move ${label} down`} title="Down" disabled={i === ids.length - 1} onClick={() => move(id, bar, ids[i + 1])}>
                <ChevronDown size={18} />
              </button>
              <button className="clickable-icon" aria-label={`Move ${label} to the ${place}`} title={`To the ${place}`} onClick={() => move(id, opposite(bar))}>
                {other === "right" ? <PanelRight size={18} /> : <PanelLeft size={18} />}
              </button>
              <Toggle value={shown} onChange={(on) => show(id, on)} label={`Show ${label}`} />
            </div>
          );
        })}
      </section>
    );
  };

  return (
    <>
      <h2>Tools and panels</h2>
      <p className="setting-item-description">
        You can also drag the icons themselves, or right-click them. With a finger or pen, hold an icon first. This is saved on this device only, so each
        device can have its own order. Hidden tools can still be opened from the command palette.
      </p>
      <Setting name="Swap left and right" description="Everything on the left goes to the right, and the other way round.">
        <button onClick={swap}>
          <ArrowLeftRight size={16} /> Swap
        </button>
      </Setting>
      <Setting name="Vault, account, help and settings" description="These are always there. Choose the side.">
        <select className="dropdown" aria-label="Side of the vault, account, help and settings" value={order.home} onChange={(e) => setHome(e.target.value as Side)}>
          <option value="left">Left</option>
          <option value="right">Right</option>
        </select>
      </Setting>
      {GROUPS.map((g) => group(g.bar, g.title))}
      <Setting name="Start again" description="Puts everything back to where it was at first.">
        <button onClick={() => updateSettings({ tools: undefined, chatPlace: "right" })}>Reset</button>
      </Setting>
    </>
  );
}
