import { expect, it } from "vitest";
import { layoutToSave, roomIn } from "./prompt";
import { arrange, arrangementOf, type Desk, layOut, newLeaf, putAtSide, shown, sizeTo, tiled, withArrangement } from "./tiles";

const [a, b, c] = ["A.md", "B.md", "C.md"].map((p) => newLeaf(p));
const one: Desk = { leaves: [a, b, c], activeId: a.id };
const three = layOut(one, [[a], [b, c]]);
const rect = (l: Desk, id: string) => arrange(l.tiles!).tiles.get(id)!;
const pathsOf = (l: Desk) => tiled(l).map((id) => l.leaves.find((x) => x.id === id)!.path);

it("understands places and sizes", () => {
  expect(["left half", "Right two-thirds", "bottom 40%", "60%", "height 30%", "50% wide", "top quarter"].map(roomIn)).toEqual([
    { side: "left", share: 1 / 2 }, { side: "right", share: 2 / 3 }, { side: "down", share: 0.4 }, { dir: "row", share: 0.6 }, { dir: "column", share: 0.3 }, { dir: "row", share: 0.5 }, { side: "up", share: 1 / 4 },
  ]);
  expect(["left", "left 5%", "100%", "right wing", "half"].map(roomIn)).toEqual([null, null, null, null, null]);
  expect(["save this layout as Work", "Save layout Deep work", "save tiles as x", "save layout", "save this layout as", "save the date"].map(layoutToSave)).toEqual(["Work", "Deep work", "x", null, null, null]);
});

it("gives a tile an exact size", () => {
  expect(rect(sizeTo(three, a.id, "row", 0.7), a.id).w).toBeCloseTo(0.7);
  expect(rect(sizeTo(three, c.id, "row", 0.3), c.id).w).toBeCloseTo(0.3);
  expect(rect(sizeTo(three, c.id, "column", 0.25), c.id).h).toBeCloseTo(0.25);
  // Nothing is above or below this one.
  expect(sizeTo(three, a.id, "column", 0.5)).toBe(three);
  expect(sizeTo(one, a.id, "row", 0.5)).toBe(one);
});

it("puts a tile at a side", () => {
  const right = putAtSide(three, a.id, "right", 1 / 3, () => newLeaf());
  expect([rect(right, a.id).x, rect(right, a.id).w, rect(right, a.id).h].map((n) => n.toFixed(2))).toEqual(["0.67", "0.33", "1.00"]);
  expect(tiled(right)).toHaveLength(3);
  expect(pathsOf(putAtSide(one, a.id, "up", 1 / 2, () => newLeaf()))).toEqual(["A.md", "B.md"]);
  expect(pathsOf(putAtSide({ leaves: [a], activeId: a.id }, a.id, "left", 1 / 2, () => newLeaf()))).toEqual(["A.md", null]);
});

it("keeps an arrangement and shows it again, with the tabs that are open", () => {
  const saved = arrangementOf(sizeTo(three, a.id, "row", 0.7));
  expect(saved.paths).toEqual(["A.md", "B.md", "C.md"]);
  const other = newLeaf("Other.md");
  const after = withArrangement({ leaves: [other, b], activeId: other.id }, JSON.parse(JSON.stringify(saved)), () => true)!;
  expect([pathsOf(after), after.leaves.length, after.leaves.includes(b)]).toEqual([["A.md", "B.md", "C.md"], 4, true]);
  expect(rect(after, after.activeId).w).toBeCloseTo(0.7);
});

it("leaves out files that are gone", () => {
  const saved = arrangementOf(three);
  expect(pathsOf(withArrangement(one, saved, (p) => p !== "B.md")!)).toEqual(["A.md", "C.md"]);
  const single = withArrangement(one, saved, (p) => p === "C.md")!;
  expect([single.tiles, shown(single)]).toEqual([undefined, [c.id]]);
  expect(withArrangement(one, saved, () => false)).toBeNull();
});
