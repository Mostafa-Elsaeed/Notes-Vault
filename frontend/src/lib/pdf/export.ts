// Puts handwriting into real PDF files. Large, so only loaded when it is needed.

import {
  appendQuadraticCurve,
  BlendMode,
  closePath,
  concatTransformationMatrix,
  EncryptedPDFError,
  fill,
  lineTo,
  moveTo,
  PDFDocument,
  PDFName,
  type PDFOperator,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingColor,
  setGraphicsState,
} from "@cantoo/pdf-lib";
import { INK_OPACITY, type InkStroke, pathOf } from "./ink";

export type Matrix = [number, number, number, number, number, number];

/** #rgb, #rrggbb or either with an opacity. */
export function readColor(color: string) {
  let hex = color.replace("#", "");
  if (hex.length < 6) hex = [...hex].map((c) => c + c).join("");
  const part = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const parts = [part(0), part(2), part(4)].map((n) => (Number.isFinite(n) ? n : 0));
  return { color: rgb(parts[0], parts[1], parts[2]), opacity: hex.length >= 8 ? part(6) : 1 };
}

/** The outlines of lines ("M", "Q", "L" and "Z" with absolute positions) in the language of PDFs. */
export function toOperators(path: string): PDFOperator[] {
  const operators: PDFOperator[] = [];
  for (const [, command, rest] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (command === "M") operators.push(moveTo(n[0], n[1]));
    else if (command === "L") for (let i = 0; i + 1 < n.length; i += 2) operators.push(lineTo(n[i], n[i + 1]));
    else if (command === "Q") for (let i = 0; i + 3 < n.length; i += 4) operators.push(appendQuadraticCurve(n[i], n[i + 1], n[i + 2], n[i + 3]));
    else if (command === "Z") operators.push(closePath());
    else throw new Error(`Unexpected "${command}" in a line.`);
  }
  return operators;
}

/** Draws filled shapes on a page. The opacities are entered into the page once each. */
export class Pen {
  private states = new Map<string, PDFName>();
  constructor(private page: PDFPage) {}

  fill(path: string, look: { color: string; opacity: number; multiply?: boolean }, matrix: Matrix) {
    const { color, opacity } = readColor(look.color);
    this.page.pushOperators(
      pushGraphicsState(),
      setGraphicsState(this.state(opacity * look.opacity, look.multiply ?? false)),
      concatTransformationMatrix(...matrix),
      setFillingColor(color),
      ...toOperators(path),
      fill(),
      popGraphicsState(),
    );
  }

  private state(opacity: number, multiply: boolean) {
    const name = `${opacity.toFixed(3)} ${multiply}`;
    let state = this.states.get(name);
    if (!state) {
      const mode = multiply ? BlendMode.Multiply : BlendMode.Normal;
      state = this.page.node.newExtGState("Ink", this.page.doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity, BM: mode }));
      this.states.set(name, state);
    }
    return state;
  }
}

/** From positions on the page as it is shown (from its top left corner, turned and cropped) to those in the file. */
export function toFile(page: PDFPage): Matrix {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  let left = Math.max(media.x, crop.x);
  let bottom = Math.max(media.y, crop.y);
  let right = Math.min(media.x + media.width, crop.x + crop.width);
  let top = Math.min(media.y + media.height, crop.y + crop.height);
  if (right <= left || top <= bottom) {
    left = media.x;
    bottom = media.y;
    right = left + media.width;
    top = bottom + media.height;
  }
  const unit = Number(page.node.get(PDFName.of("UserUnit"))?.toString() ?? 1);
  const one = 1 / (unit > 0 ? unit : 1);
  switch (((page.getRotation().angle % 360) + 360) % 360) {
    case 90:
      return [0, one, one, 0, left, bottom];
    case 180:
      return [-one, 0, 0, one, right, bottom];
    case 270:
      return [0, -one, -one, 0, right, top];
    default:
      return [one, 0, 0, -one, left, top];
  }
}

/** Opens a PDF. Many are encrypted without a password to open them; for the others the user is asked. */
async function open(bytes: Uint8Array, askPassword: (again: boolean) => Promise<string | null>) {
  try {
    return { doc: await PDFDocument.load(bytes, { updateMetadata: false }), password: "" };
  } catch (e) {
    if (!(e instanceof EncryptedPDFError)) throw e;
  }
  let password: string | null = "";
  for (let asked = false; password !== null; asked = true) {
    try {
      return { doc: await PDFDocument.load(bytes, { password, updateMetadata: false }), password };
    } catch (e) {
      if (!/password/i.test((e as Error).message)) throw e;
    }
    password = await askPassword(asked);
  }
  return null;
}

/** A copy of a PDF with the ink as a part of its pages; null when the user has no password for it. */
export async function withInk(bytes: Uint8Array, strokes: InkStroke[], askPassword: (again: boolean) => Promise<string | null>) {
  const opened = await open(bytes, askPassword);
  if (!opened) return null;
  const { doc, password } = opened;
  const pages = doc.getPages();
  const pens = new Map<number, { pen: Pen; matrix: Matrix }>();
  for (const stroke of strokes) {
    const page = pages[stroke.page - 1];
    if (!page) continue;
    let on = pens.get(stroke.page);
    if (!on) pens.set(stroke.page, (on = { pen: new Pen(page), matrix: toFile(page) }));
    on.pen.fill(pathOf(stroke), { color: stroke.color, opacity: INK_OPACITY[stroke.tool], multiply: true }, on.matrix);
  }
  // The copy opens with the same password as the original.
  if (password) await doc.encrypt({ userPassword: password, ownerPassword: password, permissions: { printing: "highResolution", copying: true, modifying: true, annotating: true } });
  return doc.save({ updateFieldAppearances: false });
}
