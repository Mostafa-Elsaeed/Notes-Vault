import { describe, expect, it } from "vitest";
import { layOut, type Span } from "./pages";

const lines = (count: number, width: number, step = 60): Span[] => Array.from({ length: count }, (_, i) => [0, i * step, width, i * step + 40]);

describe("the pages of a whiteboard", () => {
  it("one page for a few lines, not larger than on the screen", () => {
    const s = layOut(lines(4, 400));
    expect(s.pages).toEqual([{ top: 0, bottom: 220 }]);
    expect(s.scale).toBe(0.75);
    expect(s.width).toBeLessThan(s.height);
  });
  it("lies on its side for a wide drawing", () => {
    const s = layOut([[0, 0, 1600, 700]]);
    expect(s.width).toBeGreaterThan(s.height);
    expect(s.pages).toHaveLength(1);
  });
  it("divides a long text between its lines, without losing any", () => {
    const all = lines(80, 1000);
    const { pages, scale, height, margin } = layOut(all);
    expect(pages.length).toBeGreaterThan(2);
    for (const p of pages) expect((p.bottom - p.top) * scale).toBeLessThanOrEqual(height - 2 * margin + 0.1);
    for (const [, top, , bottom] of all) expect(pages.filter((p) => p.top <= top && p.bottom >= bottom)).toHaveLength(1);
  });
  it("cuts what is longer than a page", () => {
    const { pages } = layOut([[0, 0, 500, 5000]]);
    expect(pages[0].top).toBe(0);
    expect(pages.at(-1)!.bottom).toBe(5000);
    pages.slice(1).forEach((p, i) => expect(p.top).toBe(pages[i].bottom));
  });
  it("makes one large page of a huge board", () => {
    const s = layOut([[0, 0, 6000, 4000]]);
    expect(s.pages).toHaveLength(1);
    expect(s.width).toBeGreaterThan(4000);
    expect(layOut([[0, 0, 90000, 100]]).width).toBeLessThanOrEqual(14400.01);
  });
});
