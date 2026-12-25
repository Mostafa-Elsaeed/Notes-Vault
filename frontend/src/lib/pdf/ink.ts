// What is written on a PDF. It is kept in a file of its own next to it ("Paper.pdf.ink"), so the PDF never changes.

import { getStroke } from "perfect-freehand";
import { type BoardElement, type BoardFile, mergeBoards, sameElements } from "@/lib/board/file";
import { isCaught, type Point, type Stroke } from "@/lib/board/ink";

/** A line on a page. Positions and widths are in the units of the page, from its top left corner. */
export interface InkStroke extends BoardElement {
  page: number;
  tool: "pen" | "highlighter";
  color: string;
  width: number;
  /** With the pressure of a pen; without, the speed decides about the width. */
  points: ([number, number] | [number, number, number])[];
}

export const INK_OPACITY = { pen: 1, highlighter: 0.45 };

const isNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function isStroke(value: unknown): value is InkStroke {
  const s = value as InkStroke | null;
  return (
    typeof s === "object" && s !== null && typeof s.id === "string" && isNumber(s.page) && (s.tool === "pen" || s.tool === "highlighter") &&
    // The file can come from anywhere, and this goes into the page.
    typeof s.color === "string" && /^#[0-9a-f]{3,8}$/i.test(s.color) && isNumber(s.width) && isNumber(s.version) && isNumber(s.versionNonce) &&
    Array.isArray(s.points) && s.points.length > 0 && s.points.every((p) => Array.isArray(p) && p.length >= 2 && p.every(isNumber))
  );
}

/** Throws when the text is something else. */
export function parseInk(text: string): InkStroke[] {
  if (!text.trim()) return [];
  const data = JSON.parse(text) as { type?: unknown; strokes?: unknown } | null;
  if (data?.type !== "notesvault-ink" || !Array.isArray(data.strokes)) throw new Error("This is not a file with handwriting.");
  return data.strokes.filter(isStroke);
}

/** One stroke per line: small, and Git shows what changed. */
export const writeInk = (strokes: InkStroke[]) =>
  `{\n"type": "notesvault-ink",\n"version": 1,\n"strokes": [\n${strokes.map((s) => JSON.stringify(s)).join(",\n")}\n]\n}\n`;

const asBoard = (elements: InkStroke[]): BoardFile<InkStroke> => ({ elements, appState: {}, files: {}, paper: "blank" });

/** Brings together what two devices wrote on the same PDF. */
export const mergeInk = (base: InkStroke[], mine: InkStroke[], theirs: InkStroke[]) =>
  mergeBoards(asBoard(base), asBoard(mine), asBoard(theirs)).elements;

export const newId = () => Array.from({ length: 2 }, () => Math.random().toString(36).slice(2, 10)).join("");
const nonce = () => Math.floor(Math.random() * 2 ** 31);

const round = (n: number) => Math.round(n * 100) / 100;

export function toInk(stroke: Stroke, page: number, tool: InkStroke["tool"]): InkStroke {
  const points = stroke.points.map(([x, y], i): InkStroke["points"][number] =>
    stroke.simulatePressure ? [round(stroke.x + x), round(stroke.y + y)] : [round(stroke.x + x), round(stroke.y + y), stroke.pressures[i] ?? 0.5],
  );
  return { id: newId(), version: 1, versionNonce: nonce(), page, tool, color: stroke.strokeColor, width: stroke.strokeWidth, points };
}

const middle = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const pair = (p: number[]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;

/** The outline of a line as an SVG path, in the shape that lines have on a whiteboard. */
export function outline({ points, width }: Pick<InkStroke, "points" | "width">, finished = true) {
  // A dot: a line of one point would have no shape.
  const line = points.length > 1 ? points : [points[0], [points[0][0] + 0.01, points[0][1] + 0.01, ...points[0].slice(2)]];
  const edge = getStroke(line, {
    size: width,
    thinning: 0.6,
    smoothing: 0.5,
    streamline: 0.5,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    simulatePressure: points[0].length < 3,
    last: finished,
  });
  if (!edge.length) return "";
  return `M${pair(edge[0])}Q${edge.map((p, i) => `${pair(p)} ${pair(middle(p, edge[(i + 1) % edge.length]))}`).join(" ")}Z`;
}

const paths = new WeakMap<InkStroke, string>();
export function pathOf(stroke: InkStroke) {
  let path = paths.get(stroke);
  if (path === undefined) paths.set(stroke, (path = outline(stroke)));
  return path;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const boxes = new WeakMap<InkStroke, Box>();
export function boxOf(stroke: InkStroke): Box {
  let box = boxes.get(stroke);
  if (!box) {
    box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const [x, y] of stroke.points) {
      box.left = Math.min(box.left, x - stroke.width / 2);
      box.right = Math.max(box.right, x + stroke.width / 2);
      box.top = Math.min(box.top, y - stroke.width / 2);
      box.bottom = Math.max(box.bottom, y + stroke.width / 2);
    }
    boxes.set(stroke, box);
  }
  return box;
}

export function boxAround(strokes: InkStroke[]): Box | null {
  if (!strokes.length) return null;
  const all = strokes.map(boxOf);
  return {
    left: Math.min(...all.map((b) => b.left)),
    top: Math.min(...all.map((b) => b.top)),
    right: Math.max(...all.map((b) => b.right)),
    bottom: Math.max(...all.map((b) => b.bottom)),
  };
}

/** The square of the shortest distance between two line segments. */
function between(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  const toSegment = (p: Point, q: Point, r: Point) => {
    const dx = r[0] - q[0];
    const dy = r[1] - q[1];
    const t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / (dx * dx + dy * dy || 1)));
    return (p[0] - q[0] - t * dx) ** 2 + (p[1] - q[1] - t * dy) ** 2;
  };
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

/** Whether an eraser touches a line on its way from one point to the next. */
export function touches(stroke: InkStroke, from: Point, to: Point, radius: number) {
  const box = boxOf(stroke);
  if (Math.max(from[0], to[0]) < box.left - radius || Math.min(from[0], to[0]) > box.right + radius) return false;
  if (Math.max(from[1], to[1]) < box.top - radius || Math.min(from[1], to[1]) > box.bottom + radius) return false;
  const reach = (radius + stroke.width / 2) ** 2;
  return stroke.points.some((p, i) => {
    const before = stroke.points[Math.max(0, i - 1)];
    return between(from, to, [before[0], before[1]], [p[0], p[1]]) <= reach;
  });
}

export const inLoop = (stroke: InkStroke, loop: Point[]) =>
  loop.length > 2 && isCaught({ x: 0, y: 0, width: 0, height: 0, angle: 0, points: stroke.points }, loop);

type Change = { id: string; before: InkStroke | null; after: InkStroke | null };

/** The lines of one PDF, with undo. */
export class InkDocument {
  private strokes = new Map<string, InkStroke>();
  private pages = new Map<number, InkStroke[]>();
  private done: Change[][] = [];
  private undone: Change[][] = [];
  private listeners = new Set<() => void>();

  constructor(
    strokes: InkStroke[],
    private onEdit: () => void,
  ) {
    this.show(strokes);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  /** The same list as long as nothing on the page changes. */
  on(page: number): InkStroke[] {
    return this.pages.get(page) ?? NONE;
  }

  all() {
    return [...this.strokes.values()];
  }

  /** @param step Changes with the same one are undone together: everything one stroke of the eraser took away. */
  edit(changes: Change[], step?: { open: boolean }) {
    if (!changes.length) return;
    if (step?.open) this.done.at(-1)!.push(...changes);
    else this.done.push([...changes]);
    if (step) step.open = true;
    if (this.done.length > 500) this.done.shift();
    this.undone = [];
    this.apply(changes.map((c) => [c.id, c.after]));
  }

  add(stroke: InkStroke) {
    this.edit([{ id: stroke.id, before: null, after: stroke }]);
  }

  remove(strokes: InkStroke[], step?: { open: boolean }) {
    this.edit(strokes.map((s) => ({ id: s.id, before: s, after: null })), step);
  }

  move(strokes: InkStroke[], dx: number, dy: number) {
    this.edit(
      strokes.map((s) => ({
        id: s.id,
        before: s,
        after: { ...s, points: s.points.map(([x, y, ...rest]) => [round(x + dx), round(y + dy), ...rest] as InkStroke["points"][number]) },
      })),
    );
  }

  undo() {
    const step = this.done.pop();
    if (!step) return;
    this.undone.push(step);
    this.apply([...step].reverse().map((c) => [c.id, c.before]));
  }

  redo() {
    const step = this.undone.pop();
    if (!step) return;
    this.done.push(step);
    this.apply(step.map((c) => [c.id, c.after]));
  }

  /** Shows what the server has, merged already. */
  receive(strokes: InkStroke[]) {
    if (!sameElements(strokes, this.all())) this.show(strokes);
  }

  private apply(changes: [string, InkStroke | null][]) {
    const pages = new Set<number>();
    for (const [id, stroke] of changes) {
      const now = this.strokes.get(id);
      if (now) pages.add(now.page);
      if (stroke) {
        // Newer than on any other device, also when an old state comes back.
        const next = { ...stroke, version: Math.max(now?.version ?? 0, stroke.version) + 1, versionNonce: nonce() };
        this.strokes.set(id, next);
        pages.add(next.page);
      } else this.strokes.delete(id);
    }
    for (const page of pages) this.pages.set(page, this.all().filter((s) => s.page === page));
    this.tell();
    this.onEdit();
  }

  private show(strokes: InkStroke[]) {
    this.strokes = new Map(strokes.map((s) => [s.id, s]));
    this.pages = new Map();
    for (const s of strokes) {
      const page = this.pages.get(s.page);
      if (page) page.push(s);
      else this.pages.set(s.page, [s]);
    }
    this.tell();
  }

  private tell() {
    for (const fn of [...this.listeners]) fn();
  }
}

const NONE: InkStroke[] = [];
