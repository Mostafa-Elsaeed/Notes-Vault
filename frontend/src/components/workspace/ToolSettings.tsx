"use client";

// Settings → Tools and panels: a small picture of the workspace, in which the tools can be moved around.

import { ArrowDown, ArrowLeftRight, ArrowUp, Eye, EyeOff, PanelLeft, PanelRight, RotateCcw, Settings, Undo2 } from "@/components/ui/appIcons";
import { useState } from "react";
import { useScreen } from "@/lib/screen";
import { getSettings, updateSettings } from "@/lib/settings";
import { type Bar, barOf, isEdge, opposite, otherSide, type Side, sideOf } from "@/lib/tools";
import { useTools } from "./tools";
import type { MenuItem } from "./ui";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

/** The vault, the account, help and settings: they move together, and only from side to side. */
const HOME = "home";
const HIDDEN = "hidden";
const SIDE = "side";

const sideIcon = (side: Side) => (side === "left" ? <PanelLeft size={16} /> : <PanelRight size={16} />);

export function ToolSettings() {
  const ws = useWorkspace();
  const desktop = useScreen() === "desktop";
  const { order, find, move, show, swap, setHome } = useTools();
  const [before, setBefore] = useState<ReturnType<typeof getSettings> | null>(null);
  const changed = !!getSettings().tools;

  const shownIn = (bar: Bar) => order[bar].filter((id) => find(id) && !order.hidden.includes(id));

  const openMenu = (id: string, x: number, y: number) => {
    const items: MenuItem[] = [];
    const bar = barOf(order, id);
    if (id === HOME) {
      const side = otherSide(order.home);
      items.push({ title: `Move to the ${side}`, icon: sideIcon(side), onClick: () => setHome(side) });
    } else if (bar && order.hidden.includes(id)) {
      items.push({ title: "Show again", icon: <Eye size={16} />, onClick: () => show(id, true) });
    } else if (bar) {
      const ids = shownIn(bar);
      const at = ids.indexOf(id);
      const side = otherSide(sideOf(bar));
      if (at > 0) items.push({ title: "Move up", icon: <ArrowUp size={16} />, onClick: () => move(id, bar, ids[at - 1]) });
      if (at < ids.length - 1) items.push({ title: "Move down", icon: <ArrowDown size={16} />, onClick: () => move(id, bar, ids[at + 1]) });
      items.push({ title: `Move to the ${side}`, icon: sideIcon(side), onClick: () => move(id, opposite(bar)) });
      items.push({ separator: true }, { title: "Hide", icon: <EyeOff size={16} />, onClick: () => show(id, false) });
    }
    ws.showMenu({ clientX: x, clientY: y } as React.MouseEvent, items);
  };

  const drag = useCardDrag((id, target, at) => {
    const cut = target.indexOf(":");
    const [bar, to] = [target.slice(0, cut), target.slice(cut + 1)];
    if (to === id) {
      // Held and let go again. The mouse press that follows would close the menu.
      if (at.touch) setTimeout(() => openMenu(id, at.x, at.y), 60);
    } else if (id === HOME) setHome(to as Side);
    else if (bar === HIDDEN) {
      if (!order.hidden.includes(id)) show(id, false);
    } else if (bar === SIDE) {
      // Somewhere in the other column: into the list it belongs to.
      const from = barOf(order, id)!;
      if (sideOf(from) !== to || order.hidden.includes(id)) move(id, sideOf(from) === to ? from : opposite(from));
    } else move(id, bar as Bar, to || undefined);
  });

  const tile = (id: string, place: string, kind: string, label: string, icon: React.ReactNode, note?: string) => (
    <button
      key={id}
      className="tool-tile"
      data-item={id}
      data-drop={kind === HOME ? undefined : `${place}:${id}`}
      data-kind={kind}
      aria-haspopup="menu"
      onPointerDown={(e) => drag(e, id)}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        openMenu(id, box.left + 8, box.bottom + 4);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(id, e.clientX, e.clientY);
      }}
    >
      {icon}
      <span className="tool-tile-label">
        {label}
        {note && <small>{note}</small>}
      </span>
    </button>
  );
  const tool = (id: string, place: string) => {
    const { short, icon, note } = find(id)!;
    return tile(id, place, isEdge(barOf(order, id)!) ? "button" : "panel", short, icon, note);
  };

  const list = (bar: Bar) => {
    const ids = shownIn(bar);
    const edge = isEdge(bar);
    const title = edge ? "Icon bar" : "Sidebar tabs";
    return (
      <div className="tool-list" role="group" aria-label={`${title}, ${sideOf(bar)}`} data-drop={`${bar}:`} data-kind={edge ? "button" : "panel"}>
        <div className="tool-list-title">{title}</div>
        {ids.map((id) => tool(id, bar))}
        {ids.length === 0 && <div className="tool-list-empty">Drop {edge ? "icons" : "tabs"} here</div>}
      </div>
    );
  };

  const column = (side: Side) => (
    <section className="tool-side" aria-label={`${side} side`} data-drop={`${SIDE}:${side}`} data-kind="home button panel">
      <h3>
        {sideIcon(side)} {side === "left" ? "Left" : "Right"}
      </h3>
      {list(`${side}Bar`)}
      {list(side)}
      {order.home === side && (
        <div className="tool-list mod-home">
          {tile(HOME, HOME, HOME, "Vault and settings", <Settings size={16} />)}
        </div>
      )}
    </section>
  );

  const hidden = [...order.leftBar, ...order.rightBar, ...order.left, ...order.right].filter((id) => find(id) && order.hidden.includes(id));

  return (
    <div className="tool-map">
      <h2>Tools and panels</h2>
      <p className="setting-item-description">
        <b>Drag</b> a tool to where you want it, or <b>{desktop ? "click" : "tap"}</b> it for more.
        {!desktop && " Hold it for a moment before you drag."}
      </p>
      <div className="tool-actions">
        <button className="mod-icon-text" onClick={swap}>
          <ArrowLeftRight size={16} /> Swap sides
        </button>
        {before && !changed ? (
          <button
            className="mod-icon-text"
            onClick={() => {
              updateSettings({ tools: before.tools, chatPlace: before.chatPlace });
              setBefore(null);
            }}
          >
            <Undo2 size={16} /> Undo reset
          </button>
        ) : (
          <button
            className="mod-icon-text"
            disabled={!changed}
            onClick={() => {
              setBefore(getSettings());
              updateSettings({ tools: undefined, chatPlace: "right" });
            }}
          >
            <RotateCcw size={16} /> Reset
          </button>
        )}
      </div>
      <div className="tool-sides">
        {column("left")}
        {column("right")}
      </div>
      <section className="tool-hidden" aria-label="Hidden" data-drop={`${HIDDEN}:`} data-kind="button panel">
        <h3>
          <EyeOff size={16} /> Hidden
        </h3>
        {hidden.length > 0 ? <div className="tool-hidden-list">{hidden.map((id) => tool(id, HIDDEN))}</div> : <div className="tool-list-empty">Drop tools here to hide them</div>}
      </section>
      <p className="setting-item-description">Hidden tools still open from the command palette. Each device keeps its own order.</p>
    </div>
  );
}
