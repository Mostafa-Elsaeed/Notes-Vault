"use client";

// The bars at the edges, and moving their tools and the panels of the sidebars around. ToolSettings.tsx has the settings page.

import { ArrowLeftRight, EyeOff, HelpCircle, PanelLeft, PanelRight, Puzzle, Settings, SlidersHorizontal, TOOL_ICONS } from "@/components/ui/appIcons";
import { useAiStatus } from "@/lib/ai";
import { closeCalendar } from "@/lib/calendar/open";
import { hasTasks, isOn, useFeatures } from "@/lib/features";
import { useSettings } from "@/lib/settings";
import { type Bar, barOf, currentOrder, opposite, placeTool, saveOrder, showTool, type Side, sideOf, swapSides, withPlugins } from "@/lib/tools";
import { HABITS_TAB, TASKS_TAB, TEMPLATES_TAB, viewOfTool } from "@/lib/viewTab";
import { useVoiceStatus } from "@/lib/voice/jobs";
import { CalendarRibbonButton } from "./Calendar";
import { SuggestionsRibbonButton } from "./ConnectedApps";
import { GitHubRibbonButton } from "./GitHubSettings";
import { PeerRibbonButton } from "./PeerButton";
import { DomSlot, PluginIcon, usePluginHost } from "./plugins";
import { MissedButton } from "./Missed";
import { swapLayout } from "./commands";
import { openItems, ViewRibbonButton } from "./openMenu";
import { useKeyHint } from "./useShortcuts";
import { useCardDrag } from "./useCardDrag";
import { VoiceRibbonButton } from "./Voice";
import { type Panel, useWorkspace } from "./WorkspaceContext";

interface Tool {
  label: string;
  short: string;
  icon: React.ReactNode;
  note?: string;
}

/** What it does, its icon, and a short name for the settings page. */
const TOOLS: Record<string, [string, typeof TOOL_ICONS.files, string?]> = {
  switcher: ["Open quick switcher", TOOL_ICONS.switcher, "Quick switcher"],
  note: ["Create new note", TOOL_ICONS.note, "New note"],
  board: ["Create new whiteboard", TOOL_ICONS.board, "Whiteboard"],
  calendar: ["Calendar", TOOL_ICONS.calendar],
  tasks: ["Tasks", TOOL_ICONS.tasks],
  habits: ["Habits", TOOL_ICONS.habits],
  missed: ["Missed tasks and habits", TOOL_ICONS.missed, "Missed"],
  templates: ["Templates", TOOL_ICONS.templates],
  voice: ["Record a voice note", TOOL_ICONS.voice, "Voice note"],
  commands: ["Open command palette", TOOL_ICONS.commands, "Commands"],
  clip: ["Clip web page", TOOL_ICONS.clip, "Web clipper"],
  github: ["GitHub sync", TOOL_ICONS.github, "GitHub sync"],
  peers: ["Sync with linked servers", TOOL_ICONS.peers, "Server sync"],
  suggestions: ["Review suggested changes", TOOL_ICONS.suggestions, "AI suggestions"],
  files: ["Files", TOOL_ICONS.files],
  search: ["Search", TOOL_ICONS.search],
  tags: ["Tags", TOOL_ICONS.tags],
  backlinks: ["Backlinks", TOOL_ICONS.backlinks],
  outgoing: ["Outgoing links", TOOL_ICONS.outgoing],
  outline: ["Outline", TOOL_ICONS.outline],
  chat: ["AI chat", TOOL_ICONS.chat],
};

/** Only there sometimes, which the settings page has to say. */
const NOTES: Record<string, string> = {
  peers: "Once a server is linked",
  suggestions: "When there are any",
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
    calendar: !isOn("calendar", features),
    tasks: !isOn("tasks", features),
    habits: !isOn("habits", features),
    missed: !isOn("missed", features) || !hasTasks(features),
    templates: !isOn("templates", features),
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
      const [label, Icon, short = label] = TOOLS[id];
      return off[id] ? undefined : { label, short, icon: <Icon size={16} />, note: NOTES[id] };
    }
    const item = ribbonItems.find((r) => ribbonId(r) === id);
    if (item) return { label: item.title, short: item.title, icon: <Puzzle size={16} /> };
    const leaf = leaves.find((l) => viewId(l) === id);
    return leaf && { label: leaf.getDisplayText(), short: leaf.getDisplayText(), icon: <PluginIcon name={leaf.getIcon()} /> };
  };

  /** The tabs of a sidebar. A hidden panel has one as long as a command shows it. */
  const tabs = (side: Side): (Pick<Tool, "label" | "icon"> & { id: Panel; tool: string })[] =>
    order[side].flatMap((tool) => {
      const views = leaves.filter((l) => viewId(l) === tool).map((l) => ({ id: `plugin:${l.id}` as Panel, tool, label: l.getDisplayText(), icon: <PluginIcon name={l.getIcon()} /> }));
      const own = find(tool);
      const all = views.length ? views : own ? [{ ...own, id: tool as Panel, tool }] : [];
      return all.filter((t) => !order.hidden.includes(tool) || t.id === ws.layout[`${side}Tab`]);
    });

  const canArrange = isOn("arrangeTools", features);

  const move = (id: string, bar: Bar, to?: string) => {
    const next = placeTool(order, id, bar, to);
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
    ws.setLayout(swapLayout);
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
    const view = viewOfTool(id);
    ws.showMenu(at as React.MouseEvent, [
      ...(view ? [...openItems(ws, view), { separator: true }] : []),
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
  const { hint } = useKeyHint();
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
      case "calendar":
        return <CalendarRibbonButton />;
      case "tasks":
        return <ViewRibbonButton path={TASKS_TAB} icon="tasks" command="tasks:open" />;
      case "habits":
        return <ViewRibbonButton path={HABITS_TAB} icon="habits" command="tasks:habits" />;
      case "missed":
        return <MissedButton />;
      case "templates":
        return (
          // The calendar would cover the first cards.
          <ViewRibbonButton path={TEMPLATES_TAB} icon="templates" command="templates:open" onOpen={closeCalendar} />
        );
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
            title={`All commands and their keys${hint("command-palette:open")}`}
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
