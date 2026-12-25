// Handwriting on its way to the AI that reads it: divided into parts, so that a new line does not mean reading everything
// again, and each part as a picture of the pen's lines alone.

import { type BoardElement, isBoard, parseBoard } from "@/lib/board/file";
import { boxAround, boxOf, type InkStroke, outline, parseInk } from "@/lib/pdf/ink";

/** A line of the pen, with positions on the page or board. */
export type Line = Pick<InkStroke, "points" | "width">;

export interface Part {
  /** The same as long as the lines stay the same, wherever on the board they are. */
  key: string;
  /** The page of the PDF; on a board only the order. */
  page: number;
  lines: Line[];
}

/** How much goes into one picture, in the units of the page or board: with more, the letters get too small to read. */
const PDF_ROOM = { width: 620, height: 450 };
const BOARD_ROOM = { width: 1400, height: 1000 };

/** Pictures larger than this are made smaller by the AI providers. */
const LONGEST = 1568;
const LARGEST_SCALE = 4;
const EDGE = 24;

export function partsOf(path: string, text: string): Part[] {
  if (isBoard(path)) return divide(boardLines(parseBoard(text).elements), BOARD_ROOM).map((lines, i) => ({ key: keyOf(lines), page: i + 1, lines }));
  const pages = new Map<number, Line[]>();
  // The highlighter marks words, but does not write any.
  for (const stroke of parseInk(text)) if (stroke.tool === "pen") pages.set(stroke.page, [...(pages.get(stroke.page) ?? []), stroke]);
  return [...pages]
    .sort(([a], [b]) => a - b)
    .flatMap(([page, all]) => divide(all, PDF_ROOM).map((lines) => ({ key: keyOf(lines, page), page, lines })));
}

interface FreeDraw extends BoardElement {
  type: string;
  x: number;
  y: number;
  angle?: number;
  opacity?: number;
  strokeWidth: number;
  points: [number, number][];
  pressures?: number[];
  simulatePressure?: boolean;
}

/** From the widths of Excalidraw's lines to units of the board. */
const LINE_WIDTH = 4.25;

function boardLines(elements: BoardElement[]): Line[] {
  return (elements as FreeDraw[])
    // What can be seen through is a highlighter.
    .filter((e) => e.type === "freedraw" && !e.isDeleted && (e.opacity ?? 100) > 60 && Array.isArray(e.points) && e.points.length > 0)
    .map((e) => {
      const xs = e.points.map((p) => p[0]);
      const ys = e.points.map((p) => p[1]);
      const cx = (least(xs) + most(xs)) / 2;
      const cy = (least(ys) + most(ys)) / 2;
      const cos = Math.cos(e.angle ?? 0);
      const sin = Math.sin(e.angle ?? 0);
      const pressures = !e.simulatePressure && e.pressures?.length ? e.pressures : null;
      return {
        width: e.strokeWidth * LINE_WIDTH,
        points: e.points.map(([px, py], i): Line["points"][number] => {
          const x = e.x + cx + (px - cx) * cos - (py - cy) * sin;
          const y = e.y + cy + (px - cx) * sin + (py - cy) * cos;
          return pressures ? [x, y, pressures[i] ?? pressures.at(-1)!] : [x, y];
        }),
      };
    });
}

const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity);

/** From top to bottom, and what is still too wide from left to right. New writing at the end leaves the parts before it as they are. */
function divide(lines: Line[], room: { width: number; height: number }) {
  return cut(lines, room.height, (l) => [box(l).top, box(l).bottom]).flatMap((row) => cut(row, room.width, (l) => [box(l).left, box(l).right]));
}

/** Cuts where the fewest lines are cut through: between two lines of writing, or two words. */
function cut(lines: Line[], room: number, span: (line: Line) => [number, number]) {
  const parts: Line[][] = [];
  let rest = lines.map((line) => ({ line, span: span(line) })).sort((a, b) => a.span[0] - b.span[0]);
  while (rest.length) {
    const start = rest[0].span[0];
    if (most(rest.map((r) => r.span[1])) - start <= room) {
      parts.push(rest.map((r) => r.line));
      break;
    }
    let best = start + room;
    let fewest = Infinity;
    for (let i = 0; i <= 80 && fewest; i++) {
      const at = start + room * (1 - i / 160);
      const through = rest.filter((r) => r.span[0] < at && r.span[1] > at).length;
      if (through < fewest) {
        fewest = through;
        best = at;
      }
    }
    // Each line goes to the side that most of it is on. The first one always goes along, however long it is.
    const here = rest.filter((r, i) => i === 0 || (r.span[0] + r.span[1]) / 2 < best);
    parts.push(here.map((r) => r.line));
    const taken = new Set(here);
    rest = rest.filter((r) => !taken.has(r));
  }
  return parts;
}

const box = (line: Line) => boxOf(line as InkStroke);

function keyOf(lines: Line[], page = 0) {
  const { left, top } = boxAround(lines as InkStroke[])!;
  const shapes = lines.map((l) => `${l.width.toFixed(1)}:${l.points.map(([x, y]) => `${(x - left).toFixed(1)},${(y - top).toFixed(1)}`).join(" ")}`);
  const text = `${page}|${shapes.sort().join("|")}`;
  // The 1 is for this way of drawing: with another, everything would be read again.
  return `1${hash(text, 1)}${hash(text, 2)}`;
}

/** cyrb53. The browser's own functions are only there on https, and nothing here has to be secret. */
function hash(text: string, seed: number) {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
}

/** Black on white, whatever the color of the ink. */
export async function draw(lines: Line[]): Promise<Blob> {
  const area = boxAround(lines as InkStroke[])!;
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const scale = Math.min(LARGEST_SCALE, (LONGEST - 2 * EDGE) / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale) + 2 * EDGE;
  canvas.height = Math.ceil(height * scale) + 2 * EDGE;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, EDGE - area.left * scale, EDGE - area.top * scale);
  context.fillStyle = "#000";
  for (const line of lines) context.fill(new Path2D(outline(line)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  canvas.width = 0; // Safari keeps the memory otherwise.
  if (!blob) throw new Error("The handwriting could not be drawn.");
  return blob;
}
