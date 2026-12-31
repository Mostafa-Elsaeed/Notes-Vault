import { describe, expect, it } from "vitest";
import { addTile, allLeaves, arrange, closeTab, type Desks, evenOut, fromTwoPanes, goToDesk, grow, joinDesks, layOut, type Leaf, mapLeaves, moveTile, neighbour, others, sendToDesk, setShare, settle, showBeside, shown, swapTiles, tiled, turn, usedDesks } from "./tiles";

const leaf = (id: string, path: string | null = `${id}.md`): Leaf => ({ id, path, mode: "source", history: [path], index: 0 });
let count = 0;
const blank = () => leaf(`new${++count}`, null);
const start: Desks = { leaves: [leaf("a"), leaf("b"), leaf("c")], activeId: "a" };
const active = (l: Desks, activeId: string) => settle({ ...l, activeId });
/** a on the left; b above c on the right. */
const three = settle(addTile(active(addTile(start, "a", leaf("b"), "row"), "b"), "b", leaf("c"), "column"));

describe("tiles", () => {
  it("split the one in use", () => {
    expect(shown(start)).toEqual(["a"]);
    expect(shown(three)).toEqual(["a", "b", "c"]);
    expect(Object.fromEntries(arrange(three.tiles!).tiles)).toEqual({
      a: { x: 0, y: 0, w: 0.5, h: 1 },
      b: { x: 0.5, y: 0, w: 0.5, h: 0.5 },
      c: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    });
    const l = addTile(start, "a", leaf("d"));
    expect(l.leaves.map((x) => x.id)).toEqual(["a", "d", "b", "c"]);
    expect(l.activeId).toBe("a");
  });

  it("can be laid out in columns", () => {
    const l = layOut(start, [[leaf("c")], [leaf("a"), leaf("d")], [leaf("e")]]);
    expect(l.leaves.map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
    const { tiles } = arrange(l.tiles!);
    expect([...tiles.keys()]).toEqual(["c", "a", "d", "e"]);
    for (const [id, x, y, w, h] of [["c", 0, 0, 1 / 3, 1], ["d", 1 / 3, 0.5, 1 / 3, 0.5], ["e", 2 / 3, 0, 1 / 3, 1]] as const) {
      const r = tiles.get(id)!;
      [x, y, w, h].forEach((n, i) => expect([r.x, r.y, r.w, r.h][i]).toBeCloseTo(n));
    }
    expect([l.activeId, layOut(start, [[leaf("b")]]).activeId, layOut(start, [])]).toEqual(["a", "b", start]);
  });

  it("have a tab once, also when it had a tile already", () => {
    expect(tiled(addTile(three, "a", leaf("c"), "column"))).toEqual(["a", "c", "b"]);
    expect(addTile(three, "a", leaf("a"))).toBe(three);
  });

  it("show a hidden tab in the tile that was used last", () => {
    const two = settle(showBeside(start, "a", leaf("b")));
    expect(shown(active(two, "c"))).toEqual(["c", "b"]);
    expect(shown(active(active(two, "b"), "c"))).toEqual(["a", "c"]);
  });

  it("give their room to the closest one when they close", () => {
    const l = closeTab(active(three, "c"), "c", blank);
    expect([l.activeId, shown(l)]).toEqual(["b", ["a", "b"]]);
    const one = closeTab(l, "b", blank);
    expect([one.activeId, one.tiles, shown(one)]).toEqual(["a", undefined, ["a"]]);
    // A tab behind them does not matter to them.
    expect(shown(closeTab({ ...three, leaves: [...three.leaves, leaf("d")] }, "d", blank))).toEqual(["a", "b", "c"]);
    expect(closeTab(one, "a", blank).leaves).toHaveLength(1);
  });

  it("find the one on each side", () => {
    expect(neighbour(three, "a", "right")).toBe("b");
    expect(neighbour(three, "c", "left")).toBe("a");
    expect(neighbour(three, "c", "up")).toBe("b");
    expect(neighbour(three, "a", "left")).toBeNull();
    expect(neighbour(three, "b", "right")).toBeNull();
    // The one that lies beside more of it.
    expect(neighbour(setShare(three, "b", 0.3), "a", "right")).toBe("c");
    // In a narrow window they are all below each other.
    expect(neighbour(three, "a", "right", true)).toBeNull();
    expect(neighbour(three, "a", "down", true)).toBe("b");
    expect(neighbour(start, "a", "right")).toBeNull();
  });

  it("swap, turn and change size", () => {
    expect(tiled(swapTiles(three, "a", "c"))).toEqual(["c", "b", "a"]);
    expect(arrange(turn(three, "c").tiles!).tiles.get("c")).toEqual({ x: 0.75, y: 0, w: 0.25, h: 1 });
    expect(arrange(grow(three, "c", 0.1).tiles!).tiles.get("c")!.h).toBeCloseTo(0.6);
    expect(arrange(grow(three, "c", 0.1, true).tiles!).tiles.get("c")!.w).toBeCloseTo(0.6);
    expect(arrange(grow(three, "a", 5).tiles!).tiles.get("a")!.w).toBeCloseTo(0.85);
    for (const r of arrange(evenOut(three).tiles!).tiles.values()) expect(r.w * r.h).toBeCloseTo(1 / 3);
    expect([swapTiles(start, "a", "b"), turn(start, "a"), grow(start, "a", 0.1), evenOut(start)]).toEqual([start, start, start, start]);
  });

  it("can be alone on the screen for a while", () => {
    const l = settle({ ...active(three, "a"), zoomed: true });
    expect([shown(l), tiled(l)]).toEqual([["a"], ["a", "b", "c"]]);
    expect(shown(active(l, "b"))).toEqual(["b"]);
    expect(settle({ ...start, zoomed: true }).zoomed).toBe(false);
  });

  it("move to a side of another one", () => {
    const at = (l: Desks) => Object.fromEntries([...arrange(l.tiles!).tiles].map(([id, { x, y, w, h }]) => [id, [x, y, w, h]]));
    expect(at(moveTile(three, "c", "a", "left"))).toEqual({ c: [0, 0, 0.25, 1], a: [0.25, 0, 0.25, 1], b: [0.5, 0, 0.5, 1] });
    expect(at(moveTile(three, "a", "c", "down"))).toEqual({ b: [0, 0, 1, 0.5], c: [0, 0.5, 1, 0.25], a: [0, 0.75, 1, 0.25] });
    expect(tiled(moveTile(three, "c", "b", "up"))).toEqual(["a", "c", "b"]);
    expect([moveTile(three, "a", "a", "up"), moveTile(three, "x", "a", "up"), moveTile(start, "a", "b", "up")]).toEqual([three, three, start]);
  });
  it("open beside in the closest tile, or in a new one", () => {
    expect(others(three, "c").map((x) => x.id)).toEqual(["b", "a"]);
    expect(shown(showBeside(three, "c", leaf("d")))).toEqual(["a", "d", "c"]);
    expect(showBeside(start, "a", leaf("d"))).toMatchObject({ activeId: "a", tiles: { dir: "row", a: "a", b: "d" } });
    expect(showBeside(three, "a", leaf("b")).tiles).toEqual(three.tiles);
  });

  it("are taken over from the time when there were two at most", () => {
    const l = settle(fromTwoPanes({ ...start, sideId: "b", mainId: "a", sideShare: 0.3 }));
    expect(l.tiles).toEqual({ dir: "row", share: 0.7, a: "a", b: "b" });
    expect("sideId" in l).toBe(false);
    expect(fromTwoPanes({ ...start, sideId: null, mainId: null })).toEqual(start);
  });
});

describe("workspaces", () => {
  it("keep their own tabs and tiles", () => {
    const second = goToDesk(three, 2, blank);
    expect([second.desk, second.leaves.length, second.tiles, usedDesks(second)]).toEqual([2, 1, undefined, [1, 2]]);
    const back = goToDesk(second, 1, blank);
    expect(back.tiles).toEqual(three.tiles);
    // An empty one is not kept.
    expect(usedDesks(back)).toEqual([1]);
    expect(goToDesk(three, 1, blank)).toBe(three);
    expect(goToDesk(three, 10, blank)).toBe(three);
  });

  it("take a tile from another one", () => {
    const there = settle(sendToDesk(active(three, "c"), "c", 3, blank));
    expect([there.desk, there.activeId, shown(there)]).toEqual([3, "c", ["c"]]);
    const back = goToDesk(there, 1, blank);
    expect(shown(back)).toEqual(["a", "b"]);
    const more = settle(sendToDesk(back, "a", 3, blank, "column"));
    expect([more.activeId, shown(more)]).toEqual(["a", ["c", "a"]]);
    expect(allLeaves(more).map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
    // The last one leaves an empty workspace behind, which is not kept.
    expect(usedDesks(sendToDesk(more.desks![1] as Desks, "b", 2, blank))).toEqual([2]);
  });

  it("follow a renamed file, and come together when turned off", () => {
    const l = goToDesk(three, 2, blank);
    const renamed = mapLeaves(l, (x) => (x.path === "b.md" ? { ...x, path: "z.md" } : x));
    expect(allLeaves(renamed).map((x) => x.path)).toEqual([null, "a.md", "z.md", "c.md"]);
    expect(joinDesks(renamed)).toMatchObject({ desk: 1, desks: {} });
    expect(joinDesks(renamed).leaves).toHaveLength(4);
  });
});
