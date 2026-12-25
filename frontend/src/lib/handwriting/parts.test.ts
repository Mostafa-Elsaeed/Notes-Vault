import { describe, expect, it } from "vitest";
import { type InkStroke, writeInk } from "@/lib/pdf/ink";
import { partsOf } from "./parts";

let id = 0;
const stroke = (page: number, x: number, y: number, tool: InkStroke["tool"] = "pen"): InkStroke => ({
  id: `s${id++}`, version: 1, versionNonce: id, page, tool, color: "#1e1e1e", width: 2, points: [[x, y, 0.5], [x + 20, y + 12, 0.6], [x + 40, y, 0.4]],
});
const ink = (...strokes: InkStroke[]) => partsOf("A.pdf.ink", writeInk(strokes));

const draw = (x: number, y: number, more = {}) => ({
  id: `e${id++}`, type: "freedraw", version: 1, versionNonce: id, x, y, width: 40, height: 20, angle: 0, opacity: 100, strokeWidth: 0.8,
  points: [[0, 0], [20, 20], [40, 0]], pressures: [0.5, 0.5, 0.5], simulatePressure: false, ...more,
});
const board = (...elements: object[]) => partsOf("A.excalidraw", JSON.stringify({ elements }));
/** Lines of writing, each of several words. */
const writing = (lines: number, words = 10) => Array.from({ length: lines * words }, (_, i) => draw((i % words) * 60, Math.floor(i / words) * 64));

describe("handwriting on a PDF", () => {
  it("is read page by page, without the highlighter", () => {
    const parts = ink(stroke(3, 10, 10), stroke(1, 10, 10), stroke(1, 60, 10), stroke(2, 10, 10, "highlighter"));
    expect(parts.map((p) => [p.page, p.lines.length])).toEqual([[1, 2], [3, 1]]);
    expect(parts.every((p) => /^[0-9a-f]{1,64}$/.test(p.key))).toBe(true);
    expect(ink()).toEqual([]);
  });

  it("only a page that changes gets another key", () => {
    const one = stroke(1, 10, 10);
    const two = stroke(2, 10, 10);
    const before = ink(one, two);
    const after = ink(two, one, stroke(2, 80, 10));
    expect(after[0].key).toBe(before[0].key);
    expect(after[1].key).not.toBe(before[1].key);
    expect(before[0].key).not.toBe(before[1].key);
  });
});

describe("handwriting on a whiteboard", () => {
  it("is the pen's lines only", () => {
    const parts = board(draw(0, 0), draw(0, 0, { opacity: 40 }), draw(0, 0, { isDeleted: true }), { ...draw(0, 0), type: "rectangle" });
    expect(parts.map((p) => p.lines.length)).toEqual([1]);
    expect(board()).toEqual([]);
  });

  it("is divided between the lines of writing, and nothing is lost", () => {
    const parts = board(...writing(40));
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.flatMap((p) => p.lines)).toHaveLength(400);
    for (const { lines } of parts) expect(lines.length % 10).toBe(0);
    expect(parts.map((p) => p.page)).toEqual(parts.map((_, i) => i + 1));
  });

  it("writing on at the end leaves the parts before it as they are", () => {
    const all = writing(40);
    const before = board(...all).map((p) => p.key);
    const after = board(...all, draw(0, 40 * 64)).map((p) => p.key);
    expect(after.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
    expect(after.at(-1)).not.toBe(before.at(-1));
  });

  it("moving everything does not change the key", () => {
    const at = (dx: number) => board(draw(dx, 0), draw(dx + 60, 5))[0].key;
    expect(at(0)).toBe(at(512));
  });

  it("divides a wide board, and gets through a line that is longer than a part", () => {
    expect(board(...writing(1, 100)).length).toBeGreaterThan(3);
    const long = draw(0, 0, { points: [[0, 0], [9000, 9000]], pressures: [] });
    expect(board(long, long, draw(0, 9500)).flatMap((p) => p.lines)).toHaveLength(3);
  });

  it("turned lines are where they are on the board", () => {
    const [{ lines }] = board(draw(100, 100, { points: [[0, 0], [40, 0]], angle: Math.PI / 2 }));
    expect(lines[0].points.map((p) => p.slice(0, 2).map((n) => Math.round(n)))).toEqual([[120, 80], [120, 120]]);
  });
});
