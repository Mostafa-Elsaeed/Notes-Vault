import { describe, expect, it } from "vitest";
import { Stroke } from "../board/ink";
import { inkedPdf, inkPath, isInk } from "./files";
import { InkDocument, inLoop, type InkStroke, mergeInk, outline, parseInk, toInk, touches, writeInk } from "./ink";

const line = (id: string, page = 1, x = 0): InkStroke => ({
  id, page, tool: "pen", color: "#1e1e1e", width: 2, version: 1, versionNonce: 1, points: [[x, 0, 0.5], [x + 10, 10, 0.6], [x + 20, 0, 0.7]],
});
const ids = (strokes: InkStroke[]) => strokes.map((s) => s.id).sort().join("");

describe("ink files", () => {
  it("belong to a PDF", () => {
    expect(inkPath("A/Paper.pdf")).toBe("A/Paper.pdf.ink");
    expect(inkedPdf("A/Paper.PDF.ink")).toBe("A/Paper.PDF");
    expect(inkedPdf("A/notes.ink")).toBeNull();
    expect(isInk("A/Paper.pdf")).toBe(false);
  });
  it("can be written and read", () => {
    expect(parseInk(writeInk([line("a"), line("b", 2)]))).toEqual([line("a"), line("b", 2)]);
    expect(parseInk("")).toEqual([]);
    expect(() => parseInk('{"type":"excalidraw"}')).toThrow();
  });
  it("leave out what is not a line", () => {
    const bad = [{ ...line("c"), color: 'red"><script>' }, { ...line("d"), points: [["x", 1]] }, null, { ...line("e"), points: [] }];
    expect(ids(parseInk(writeInk([line("a"), ...(bad as InkStroke[])])))).toBe("a");
  });
  it("take a drawn line to its place on the page", () => {
    const stroke = new Stroke(100, 50, 0.4, "#e03131", 3, 100, false);
    stroke.add(110, 55, 0.8, 1);
    expect(toInk(stroke, 4, "pen")).toMatchObject({ page: 4, color: "#e03131", width: 3, points: [[100, 50, 0.4], [110, 55, 0.8]] });
    const finger = new Stroke(1, 1, 0, "#e03131", 3, 100, true);
    expect(toInk(finger, 1, "pen").points).toEqual([[1, 1]]);
  });
  it("have a shape, also for a dot", () => {
    expect(outline(line("a"))).toMatch(/^M[\d.-]+ [\d.-]+Q.*Z$/);
    expect(outline({ points: [[5, 5, 0.5]], width: 2 })).toMatch(/^M/);
    expect(outline({ points: [[5, 5]], width: 2 })).not.toContain("NaN");
  });
});

describe("eraser and selection", () => {
  it("find lines that are crossed, also between their points", () => {
    expect(touches(line("a"), [5, 0], [5, 20], 0)).toBe(true);
    expect(touches(line("a"), [5, 20], [5, 21], 1)).toBe(false);
    expect(touches({ ...line("a"), points: [[0, 0], [100, 0]] }, [50, 3], [50, 3], 3)).toBe(true);
  });
  it("take what is inside a loop", () => {
    expect(inLoop(line("a"), [[-5, -5], [30, -5], [30, 20], [-5, 20]])).toBe(true);
    expect(inLoop(line("a"), [[15, -5], [30, -5], [30, 20], [15, 20]])).toBe(false);
  });
});

describe("a PDF with ink", () => {
  it("can undo and redo", () => {
    let edits = 0;
    const doc = new InkDocument([line("a")], () => edits++);
    doc.add(line("b"));
    doc.move(doc.on(1).filter((s) => s.id === "b"), 5, 5);
    expect(doc.on(1).find((s) => s.id === "b")!.points[0]).toEqual([5, 5, 0.5]);
    doc.undo();
    expect(doc.on(1).find((s) => s.id === "b")!.points[0]).toEqual([0, 0, 0.5]);
    doc.undo();
    expect(ids(doc.all())).toBe("a");
    doc.redo();
    expect(ids(doc.all())).toBe("ab");
    expect(edits).toBe(5);
  });
  it("undoes one stroke of the eraser at once", () => {
    const doc = new InkDocument([line("a"), line("b"), line("c")], () => {});
    const step = { open: false };
    doc.remove(doc.all().slice(0, 1), step);
    doc.remove(doc.all().slice(0, 1), step);
    expect(ids(doc.all())).toBe("c");
    doc.undo();
    expect(ids(doc.all())).toBe("abc");
  });
  it("only changes the page that was written on", () => {
    const doc = new InkDocument([line("a", 1), line("b", 2)], () => {});
    const other = doc.on(2);
    doc.add(line("c", 1));
    expect(doc.on(2)).toBe(other);
  });
  it("brings two devices together", () => {
    const base = [line("a"), line("b")];
    const here = new InkDocument(base, () => {});
    here.remove(here.all().slice(0, 1));
    here.add(line("c"));
    const there = new InkDocument(base, () => {});
    there.add(line("d"));
    expect(ids(mergeInk(base, here.all(), there.all()))).toBe("bcd");
    // What was erased and brought back stays, although the other device saw it go.
    const first = here.all();
    here.undo();
    here.undo();
    expect(ids(mergeInk(first, here.all(), first))).toBe("ab");
  });
});
