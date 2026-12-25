import { exportToCanvas, getCommonBounds, getFreeDrawSvgPath, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawFreeDrawElement, NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { clip, concatTransformationMatrix, endPath, PDFDocument, type PDFPage, popGraphicsState, pushGraphicsState, rectangle, rgb } from "@cantoo/pdf-lib";
import { type Matrix, Pen } from "@/lib/pdf/export";
import { type BoardFile, type Paper, PAPER_LINE } from "./file";
import { layOut, type Sheets, type Span } from "./pages";

/** Pixels for a unit of the board, for what is not handwriting */
const SHARPNESS = 3;
const MOST_PIXELS = 12_000_000;
const PAPER_COLOR = rgb(0.81, 0.86, 0.91);

/** Handwriting is drawn as shapes, sharp at every size. */
const isInk = (e: ExcalidrawElement): e is ExcalidrawFreeDrawElement => e.type === "freedraw" && e.backgroundColor === "transparent";

/** A whiteboard as a PDF, on as many pages as it needs; null when nothing is on it. */
export async function boardToPdf(board: BoardFile, title: string) {
  const elements = restoreElements(board.elements as unknown as ExcalidrawElement[], null).filter((e) => !e.isDeleted) as NonDeletedExcalidrawElement[];
  if (!elements.length) return null;
  const spans = new Map(elements.map((e) => [e.id, getCommonBounds([e]) as unknown as Span]));
  const sheets = layOut([...spans.values()]);
  // What is in a frame is cut off at its edge: then everything is one picture.
  const framed = elements.some((e) => e.type === "frame" || e.type === "magicframe");

  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("Notes Vault");
  for (const { top, bottom } of sheets.pages) {
    const page = doc.addPage([sheets.width, sheets.height]);
    const pen = new Pen(page);
    const { scale, margin, left } = sheets;
    /** From the board to the page, where up is up */
    const matrix: Matrix = [scale, 0, 0, -scale, margin - left * scale, sheets.height - margin + top * scale];
    drawPaper(page, board.paper, sheets, top);

    page.pushOperators(pushGraphicsState());
    // Only when something goes on: a thick line may reach over the edge of the last page.
    if (sheets.pages.length > 1) page.pushOperators(rectangle(0, sheets.height - margin - (bottom - top) * scale - 1, sheets.width, (bottom - top) * scale + 2), clip(), endPath());
    const here = elements.filter((e) => spans.get(e.id)![1] < bottom && spans.get(e.id)![3] > top - 0.01);
    let picture: NonDeletedExcalidrawElement[] = [];
    const drawPicture = async () => {
      if (!picture.length) return;
      const group = picture;
      picture = [];
      const padding = 8;
      const [x1, y1, x2, y2] = getCommonBounds(group);
      const width = x2 - x1 + 2 * padding;
      const height = y2 - y1 + 2 * padding;
      const sharpness = Math.min(SHARPNESS, 8000 / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)));
      const canvas = await exportToCanvas({
        elements: group,
        files: board.files as BinaryFiles,
        appState: { exportBackground: false, exportWithDarkMode: false, viewBackgroundColor: "transparent" },
        exportPadding: padding,
        getDimensions: (w: number, h: number) => ({ width: w * sharpness, height: h * sharpness, scale: sharpness }),
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      if (!blob) throw new Error("The pictures on this board are too large.");
      const image = await doc.embedPng(await blob.arrayBuffer());
      const w = (canvas.width / sharpness) * scale;
      const h = (canvas.height / sharpness) * scale;
      page.drawImage(image, { x: matrix[4] + (x1 - padding) * scale, y: matrix[5] - (y1 - padding) * scale - h, width: w, height: h });
    };
    for (const e of here) {
      if (framed || !isInk(e)) {
        picture.push(e);
        continue;
      }
      await drawPicture();
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
      pen.fill(getFreeDrawSvgPath(e), { color: e.strokeColor, opacity: e.opacity / 100 }, placeOf(e));
      page.pushOperators(popGraphicsState());
    }
    await drawPicture();
    page.pushOperators(popGraphicsState());
  }
  return doc.save();
}

/** Lines have positions of their own, and can be turned around their middle. */
function placeOf({ x, y, width, height, angle }: ExcalidrawFreeDrawElement): Matrix {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = width / 2;
  const cy = height / 2;
  return [cos, sin, -sin, cos, x + cx - cos * cx + sin * cy, y + cy - sin * cx - cos * cy];
}

/** The lines go over the whole page, and are where they are on the board. */
function drawPaper(page: PDFPage, paper: Paper, { width, height, scale, margin, left }: Sheets, top: number) {
  if (paper === "blank") return;
  const step = PAPER_LINE * scale;
  const first = (start: number) => ((((margin - start * scale) % step) + step) % step);
  const across: number[] = [];
  const down: number[] = [];
  for (let y = first(top); y < height; y += step) across.push(height - y);
  for (let x = first(left); x < width; x += step) down.push(x);
  if (paper === "dots") {
    for (const y of across) for (const x of down) page.drawRectangle({ x: x - 0.6, y: y - 0.6, width: 1.2, height: 1.2, color: PAPER_COLOR });
    return;
  }
  for (const y of across) page.drawLine({ start: { x: 0, y }, end: { x: width, y }, thickness: 0.5, color: PAPER_COLOR });
  if (paper === "grid") for (const x of down) page.drawLine({ start: { x, y: 0 }, end: { x, y: height }, thickness: 0.5, color: PAPER_COLOR });
}
