// Where the tools of the workspace are: the icons in the bars at both edges, and the panels in the two sidebars.

import { isOn } from "./features";
import { type ChatPlace, getSettings, updateSettings } from "./settings";

export type Side = "left" | "right";
/** The bars at the edges have buttons that do something, the sidebars have panels: neither can be where the other is. */
export type Bar = `${Side}Bar` | Side;

/** Hidden tools stay in their list, so that they come back to the same place. */
export interface ToolOrder {
  leftBar: string[];
  rightBar: string[];
  left: string[];
  right: string[];
  hidden: string[];
  /** The side with the vault, the account, help and settings. These can not be hidden. */
  home: Side;
}

const BARS: Bar[] = ["leftBar", "rightBar", "left", "right"];
export const isEdge = (bar: Bar) => bar === "leftBar" || bar === "rightBar";
export const otherSide = (side: Side): Side => (side === "left" ? "right" : "left");
export const sideOf = (bar: Bar): Side => (bar === "left" || bar === "leftBar" ? "left" : "right");
/** The same kind of place on the other side. */
export const opposite = (bar: Bar): Bar => (isEdge(bar) ? `${otherSide(sideOf(bar))}Bar` : otherSide(sideOf(bar)));

export const defaultOrder = (chat: ChatPlace = "right"): ToolOrder => ({
  leftBar: ["switcher", "note", "board", "calendar", "tasks", "habits", "missed", "templates", "voice", "commands", "clip", "github", "peers", "suggestions"],
  rightBar: [],
  left: ["files", "search", "tags", ...(chat === "left" ? ["chat"] : [])],
  right: ["backlinks", "outgoing", "outline", ...(chat === "left" ? [] : ["chat"])],
  hidden: chat === "hidden" ? ["chat"] : [],
  home: "left",
});

export const barOf = (order: ToolOrder, id: string) => BARS.find((bar) => order[bar].includes(id));

/** The saved order, with every tool in it once. One that is new since then comes after the tool it normally follows. */
export function completeOrder(saved: Partial<ToolOrder> | undefined, defaults: ToolOrder): ToolOrder {
  if (!saved) return defaults;
  const seen = new Set<string>();
  const list = (name: Bar | "hidden") => (Array.isArray(saved[name]) ? saved[name].filter((id) => typeof id === "string") : []);
  const once = (bar: Bar) => list(bar).filter((id) => !seen.has(id) && !!seen.add(id));
  const order: ToolOrder = {
    leftBar: once("leftBar"),
    rightBar: once("rightBar"),
    left: once("left"),
    right: once("right"),
    hidden: list("hidden"),
    home: saved.home === "right" ? "right" : "left",
  };
  for (const bar of BARS)
    defaults[bar].forEach((id, i) => {
      if (seen.has(id)) return;
      const earlier = defaults[bar].slice(0, i).reverse();
      const before = earlier.find((x) => order[bar].includes(x)) ?? earlier.find((x) => barOf(order, x));
      const list = order[(before && barOf(order, before)) || bar];
      list.splice(before ? list.indexOf(before) + 1 : 0, 0, id);
    });
  return order;
}

/** Adds what plugins bring, at the end of its bar, unless it has a place already. */
export function withPlugins(order: ToolOrder, buttons: string[], panels: string[]): ToolOrder {
  const fresh = (ids: string[]) => [...new Set(ids)].filter((id) => !barOf(order, id));
  return { ...order, leftBar: [...order.leftBar, ...fresh(buttons)], right: [...order.right, ...fresh(panels)] };
}

/** Puts a tool where another one is, which makes room; without one, at the end of the bar. */
export function moveTool(order: ToolOrder, id: string, bar: Bar, to?: string): ToolOrder {
  const from = barOf(order, id);
  if (!from || id === to || isEdge(from) !== isEdge(bar)) return order;
  const forward = from === bar && !!to && order[bar].indexOf(id) < order[bar].indexOf(to);
  const next = { ...order, [from]: order[from].filter((x) => x !== id) };
  const target = [...next[bar]];
  const at = to ? target.indexOf(to) : -1;
  target.splice(at < 0 ? target.length : at + (forward ? 1 : 0), 0, id);
  return { ...next, [bar]: target };
}

export function showTool(order: ToolOrder, id: string, shown: boolean): ToolOrder {
  const hidden = order.hidden.filter((x) => x !== id);
  return { ...order, hidden: shown ? hidden : [...hidden, id] };
}

/** Moves a tool and shows it: nobody moves one to a place in order not to see it. */
export function placeTool(order: ToolOrder, id: string, bar: Bar, to?: string): ToolOrder {
  const from = barOf(order, id);
  if (!from || isEdge(from) !== isEdge(bar)) return order;
  const next = moveTool(order, id, bar, to);
  return order.hidden.includes(id) ? showTool(next, id, true) : next;
}

/** Everything on the left goes to the right, and the other way round. */
export const swapSides = (o: ToolOrder): ToolOrder => ({ ...o, leftBar: o.rightBar, rightBar: o.leftBar, left: o.right, right: o.left, home: otherSide(o.home) });

export function currentOrder(): ToolOrder {
  const { tools, chatPlace } = getSettings();
  return completeOrder(isOn("arrangeTools") ? tools : undefined, defaultOrder(chatPlace));
}

/** The place of the chat is a setting of its own, too, from before the rest could be moved. */
export function saveOrder(tools: ToolOrder) {
  updateSettings({ tools, chatPlace: tools.hidden.includes("chat") ? "hidden" : tools.left.includes("chat") ? "left" : "right" });
}

export function setChatPlace(chatPlace: ChatPlace) {
  const { tools } = getSettings();
  if (!tools) return updateSettings({ chatPlace });
  const order = showTool(completeOrder(tools, defaultOrder(chatPlace)), "chat", chatPlace !== "hidden");
  updateSettings({ chatPlace, tools: chatPlace === "hidden" || barOf(order, "chat") === chatPlace ? order : moveTool(order, "chat", chatPlace) });
}

/** The change to the layout that shows a panel, in the sidebar where the user has it. */
export function reveal(panel: string, tool = panel) {
  return currentOrder().left.includes(tool) ? { leftOpen: true, leftTab: panel } : { rightOpen: true, rightTab: panel };
}
