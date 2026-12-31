import { beforeEach, expect, it, vi } from "vitest";
import { newLeaf } from "@/lib/tiles";
import { tabActions } from "./tabActions";
import type { Jump, Layout } from "./WorkspaceContext";

let layout: Layout;
const setJump = vi.fn<(jump: Jump) => void>();
const takeNotes = vi.fn(async () => {});
const tabs = tabActions({ layoutNow: () => layout, setLayout: (update) => (layout = update(layout)), setJump, takeNotes });
const paths = () => layout.leaves.map((l) => l.path);
const active = () => layout.leaves.find((l) => l.id === layout.activeId)!;

beforeEach(() => {
  vi.clearAllMocks();
  const leaves = [newLeaf("a.md"), newLeaf("b.md")];
  layout = { leaves, activeId: leaves[0].id, leftOpen: true, rightOpen: true, leftTab: "files", rightTab: "backlinks", leftWidth: 280, rightWidth: 300 };
});

it("opens a file in the active tab, and goes back to the one before", () => {
  tabs.openFile("c.md");
  expect(paths()).toEqual(["c.md", "b.md"]);
  tabs.navigate(layout.activeId, -1);
  expect(active().path).toBe("a.md");
  tabs.navigate(layout.activeId, 1);
  tabs.navigate(layout.activeId, 1);
  expect(active().path).toBe("c.md");
});

it("opens a new tab next to the active one, and goes to the place in it", () => {
  tabs.openFile("c.md", { newLeaf: true, to: { link: "x" } });
  expect(paths()).toEqual(["a.md", "c.md", "b.md"]);
  expect(active().path).toBe("c.md");
  expect(setJump).toHaveBeenCalledWith({ link: "x", leafId: layout.activeId, path: "c.md" });
});

it("shows a file beside another without opening it twice", () => {
  tabs.openBeside("B.md", layout.activeId);
  expect(paths()).toEqual(["a.md", "b.md"]);
  expect(active().path).toBe("a.md");
  tabs.toggleSplit();
  expect(layout.tiles).toBeUndefined();
});

it("takes notes on a PDF that is the only tab when the screen is split", () => {
  const leaf = newLeaf("Paper.pdf");
  layout = { ...layout, leaves: [leaf], activeId: leaf.id };
  tabs.toggleSplit();
  expect(takeNotes).toHaveBeenCalledWith(leaf.id);
});
