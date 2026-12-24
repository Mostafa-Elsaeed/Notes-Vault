import { describe, expect, it, vi } from "vitest";
import { type BoardElement, type BoardFile, mergeBoards, parseBoard, sameElements, writeBoard } from "./file";
import { FingerGestures, type Touch, type View } from "./fingers";
import { isCaught, Stroke } from "./ink";

const touch = (id: number, x: number, y: number, time: number, size = 25): Touch => ({ id, x, y, time, size });

function board() {
  let view: View = { x: 0, y: 0, zoom: 1 };
  const tap = vi.fn();
  const fingers = new FingerGestures(() => view, (v) => (view = v), tap);
  return { fingers, tap, view: () => view };
}

describe("fingers on a whiteboard", () => {
  it("move the page", () => {
    const { fingers, view } = board();
    fingers.down(touch(1, 100, 100, 0));
    fingers.move(touch(1, 104, 100, 10));
    expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
    fingers.move(touch(1, 110, 100, 20));
    fingers.move(touch(1, 160, 130, 30));
    expect(view()).toEqual({ x: 50, y: 30, zoom: 1 });
  });

  it("zoom around the point between them", () => {
    const { fingers, view } = board();
    fingers.down(touch(1, 100, 100, 0));
    fingers.down(touch(2, 200, 100, 5));
    fingers.move(touch(1, 90, 100, 10));
    fingers.move(touch(1, 80, 100, 10));
    fingers.move(touch(2, 300, 100, 10));
    const { x, y, zoom } = view();
    expect(zoom).toBeCloseTo(2);
    // The middle was at 145 when the zoom began, and is at 190 now.
    expect((145 + x) * zoom).toBeCloseTo(190);
    expect((100 + y) * zoom).toBeCloseTo(100);
  });

  it("are ignored while the pen writes and just after", () => {
    const { fingers, view, tap } = board();
    fingers.penStarts(0);
    fingers.down(touch(1, 100, 100, 10));
    fingers.move(touch(1, 200, 200, 20));
    fingers.penEnds(100);
    fingers.move(touch(1, 300, 300, 200));
    fingers.up(1, 210);
    fingers.down(touch(2, 100, 100, 400));
    fingers.move(touch(2, 200, 200, 420));
    expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(tap).not.toHaveBeenCalled();
    fingers.up(2, 430);
    fingers.down(touch(3, 100, 100, 700));
    fingers.move(touch(3, 120, 100, 710));
    fingers.move(touch(3, 150, 100, 720));
    expect(view().x).toBe(30);
  });

  it("that came just before the pen were the writing hand: the page goes back", () => {
    const { fingers, view } = board();
    fingers.down(touch(1, 100, 100, 0));
    fingers.move(touch(1, 120, 100, 10));
    fingers.move(touch(1, 150, 100, 20));
    expect(view().x).toBe(30);
    fingers.penStarts(200);
    expect(view().x).toBe(0);
    fingers.move(touch(1, 250, 100, 220));
    expect(view().x).toBe(0);
  });

  it("are not a palm, which is larger, or a whole hand", () => {
    const { fingers, view } = board();
    fingers.down(touch(1, 100, 100, 0, 90));
    fingers.move(touch(1, 200, 100, 10, 90));
    fingers.up(1, 20);
    fingers.down(touch(1, 100, 100, 30));
    fingers.move(touch(1, 120, 100, 40));
    fingers.move(touch(1, 150, 100, 50));
    fingers.move(touch(1, 170, 100, 60, 90));
    expect(view().x).toBe(0);
    fingers.up(1, 70);
    for (const id of [1, 2, 3]) fingers.down(touch(id, id * 100, 100, 100));
    fingers.move(touch(1, 300, 300, 110));
    expect(view()).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("tap with two to undo", () => {
    const { fingers, tap } = board();
    fingers.down(touch(1, 100, 100, 0));
    fingers.down(touch(2, 200, 100, 10));
    fingers.up(1, 90);
    fingers.up(2, 100);
    expect(tap).toHaveBeenCalledExactlyOnceWith(2);
  });
});

describe("ink", () => {
  it("keeps the pressure and drops positions too close to see", () => {
    const stroke = new Stroke(10, 10, 0.2, "#000", 1, 100, false);
    expect(stroke.add(10.1, 10, 0.3, 1)).toBe(false);
    expect(stroke.add(10.1, 10, 0.3, 10)).toBe(true);
    expect(stroke.add(20, 5, 0.456, 1)).toBe(true);
    expect(stroke.toElement("a")).toMatchObject({ x: 10, y: 10, width: 10, height: 5, points: [[0, 0], [0.1, 0], [10, -5]], pressures: [0.2, 0.3, 0.46] });
  });
  it("a tap is a dot", () => {
    const { points, pressures } = new Stroke(1, 1, 0.5, "#000", 1, 100, false).toElement("a");
    expect([points.length, pressures.length]).toEqual([2, 2]);
  });
  it("is selected by drawing around most of it", () => {
    const loop: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    const line = (points: number[][]) => ({ x: 90, y: 50, width: 40, height: 0, angle: 0, points });
    expect(isCaught(line([[0, 0], [-20, 0], [-40, 0]]), loop)).toBe(true);
    expect(isCaught(line([[0, 0], [20, 0], [40, 0]]), loop)).toBe(false);
    expect(isCaught({ x: 10, y: 10, width: 50, height: 50, angle: 0 }, loop)).toBe(true);
    expect(isCaught({ x: 80, y: 10, width: 50, height: 50, angle: 0 }, loop)).toBe(false);
  });
});

const el = (id: string, version = 1, more: Partial<BoardElement> = {}): BoardElement => ({ id, version, versionNonce: 0, index: `a${id}`, ...more });
const file = (...elements: BoardElement[]): BoardFile => ({ elements, appState: {}, files: {}, paper: "ruled" });
const ids = (b: BoardFile) => b.elements.map((e) => `${e.id}${e.version}`).join(" ");

describe("whiteboard files", () => {
  it("survive writing and reading, without what is deleted", () => {
    const text = writeBoard({
      elements: [el("1", 1, { fileId: "pic" }), el("2", 3, { isDeleted: true, fileId: "old" })],
      appState: { viewBackgroundColor: "#fff", scrollX: 5 },
      files: { pic: { id: "pic" }, old: { id: "old" } },
      paper: "dots",
    });
    expect(parseBoard(text)).toEqual({ elements: [el("1", 1, { fileId: "pic" })], appState: { viewBackgroundColor: "#fff" }, files: { pic: { id: "pic" } }, paper: "dots" });
    expect(JSON.parse(text).type).toBe("excalidraw");
  });
  it("an empty file is a new board, anything else must be one", () => {
    expect(parseBoard("").elements).toEqual([]);
    expect(() => parseBoard("[1]")).toThrow("not a whiteboard");
    expect(() => parseBoard("hello")).toThrow(SyntaxError);
  });

  it("changed on two devices keep the changes of both", () => {
    const base = file(el("1"), el("2"), el("3"), el("4"));
    const mine = file(el("1", 2), el("2"), el("4"), el("5"));
    const theirs = file(el("1"), el("3"), el("4", 3), el("6"));
    // 2 was deleted there, 3 here.
    expect(ids(mergeBoards(base, mine, theirs))).toBe("12 43 51 61");
    expect(sameElements(mergeBoards(base, mine, theirs).elements, mergeBoards(base, theirs, mine).elements)).toBe(true);
  });
  it("a change is kept when the other device deleted the element", () => {
    expect(ids(mergeBoards(file(el("1")), file(el("1", 2)), file()))).toBe("12");
    expect(ids(mergeBoards(file(el("1")), file(), file(el("1", 2))))).toBe("12");
  });
  it("the same element changed on both comes out the same on both", () => {
    const a = file(el("1", 2, { versionNonce: 5 }));
    const b = file(el("1", 2, { versionNonce: 9 }));
    expect(mergeBoards(file(el("1")), a, b).elements).toEqual(mergeBoards(file(el("1")), b, a).elements);
  });
  it("paper: the device that changed it decides", () => {
    const grid: BoardFile = { ...file(), paper: "grid" };
    expect(mergeBoards(file(), grid, file()).paper).toBe("grid");
    expect(mergeBoards(file(), file(), grid).paper).toBe("grid");
  });
});
