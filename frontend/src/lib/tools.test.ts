import { beforeEach, describe, expect, it } from "vitest";
import { setFeatures } from "./features";
import { getSettings, updateSettings } from "./settings";
import { completeOrder, currentOrder, defaultOrder, moveTool, reveal, saveOrder, placeTool, setChatPlace, showTool, swapSides, withPlugins } from "./tools";

const start = defaultOrder();

describe("arranging the tools", () => {
  beforeEach(() => {
    setFeatures({});
    updateSettings({ tools: undefined, chatPlace: "right" });
  });

  it("moves a tool to the place of another one, in both directions", () => {
    expect(moveTool(start, "files", "left", "tags").left).toEqual(["search", "tags", "files"]);
    expect(moveTool(start, "tags", "left", "files").left).toEqual(["tags", "files", "search"]);
    expect(moveTool(start, "files", "left").left).toEqual(["search", "tags", "files"]);
    expect(moveTool(start, "files", "left", "files")).toBe(start);
  });

  it("moves panels between the sidebars", () => {
    const order = moveTool(start, "outline", "left", "search");
    expect(order.left).toEqual(["files", "outline", "search", "tags"]);
    expect(order.right).toEqual(["backlinks", "outgoing", "chat"]);
  });

  it("keeps buttons and panels apart", () => {
    expect(moveTool(start, "note", "left")).toBe(start);
    expect(moveTool(start, "files", "rightBar")).toBe(start);
  });

  it("moves buttons between the bars at the edges", () => {
    const order = moveTool(moveTool(start, "clip", "rightBar"), "note", "rightBar", "clip");
    expect(order.rightBar).toEqual(["note", "clip"]);
    expect(order.leftBar).not.toContain("note");
  });

  it("shows a hidden tool again where it is put", () => {
    const hidden = showTool(start, "clip", false);
    expect(placeTool(hidden, "clip", "rightBar")).toMatchObject({ rightBar: ["clip"], hidden: [] });
    expect(placeTool(hidden, "clip", "left")).toBe(hidden);
    expect(placeTool(start, "clip", "leftBar", "note").leftBar.slice(0, 3)).toEqual(["switcher", "clip", "note"]);
  });

  it("swaps the sides completely, and back", () => {
    const swapped = swapSides(start);
    expect(swapped).toMatchObject({ leftBar: [], rightBar: start.leftBar, left: start.right, right: start.left, home: "right" });
    expect(swapSides(swapped)).toEqual(start);
    // What is new since then follows its neighbours.
    const old = { ...swapped, rightBar: swapped.rightBar.filter((x) => x !== "clip") };
    expect(completeOrder(old, start)).toEqual(swapped);
  });

  it("brings a hidden tool back to its place", () => {
    const hidden = showTool(start, "search", false);
    expect(hidden.hidden).toEqual(["search"]);
    expect(showTool(hidden, "search", true)).toEqual(start);
  });

  it("puts tools that are new since it was saved where they normally are", () => {
    const saved = { leftBar: ["clip", "note"], left: ["tags", "outline"], right: ["backlinks"], hidden: [] };
    const order = completeOrder(saved, start);
    expect(order.left).toEqual(["files", "search", "tags", "outline"]);
    expect(order.right).toEqual(["backlinks", "outgoing", "chat"]);
    expect([...order.leftBar].sort()).toEqual([...start.leftBar].sort());
    expect(order.leftBar.indexOf("clip")).toBeLessThan(order.leftBar.indexOf("note"));
  });

  it("survives settings that make no sense", () => {
    const order = completeOrder({ left: ["files", "files", 3], right: "x", leftBar: null, hidden: {}, home: 4 } as never, start);
    expect(order).toEqual(start);
  });

  it("remembers where the views of plugins are, also while they are not loaded", () => {
    const loaded = withPlugins(start, ["plugin:a:Go"], ["view:cal", "view:cal"]);
    expect(loaded.right.filter((x) => x === "view:cal")).toHaveLength(1);
    const moved = moveTool(loaded, "view:cal", "left", "files");
    expect(completeOrder(moved, start).left[0]).toBe("view:cal");
    expect(withPlugins(moved, ["plugin:a:Go"], ["view:cal"])).toEqual(moved);
  });

  it("agrees with the setting for the chat", () => {
    saveOrder(moveTool(currentOrder(), "chat", "left"));
    expect(getSettings().chatPlace).toBe("left");
    setChatPlace("hidden");
    expect(currentOrder().hidden).toEqual(["chat"]);
    setChatPlace("right");
    expect(currentOrder()).toMatchObject({ hidden: [], right: ["backlinks", "outgoing", "outline", "chat"] });
  });

  it("shows a panel in the sidebar where it is", () => {
    expect(reveal("search")).toEqual({ leftOpen: true, leftTab: "search" });
    saveOrder(moveTool(currentOrder(), "search", "right"));
    expect(reveal("search")).toEqual({ rightOpen: true, rightTab: "search" });
    setFeatures({ arrangeTools: false });
    expect(reveal("search")).toEqual({ leftOpen: true, leftTab: "search" });
  });
});
