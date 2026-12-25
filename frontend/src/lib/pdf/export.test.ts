import { degrees, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { readColor, toFile, toOperators, withInk } from "./export";
import type { InkStroke } from "./ink";

const load = async (data: Uint8Array, password?: string) => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs.getDocument({ data: data.slice(), password, verbosity: 0 }).promise;
};
const stroke = (page = 1): InkStroke => ({ id: "a", version: 1, versionNonce: 1, page, tool: "highlighter", color: "#ffd43b", width: 10, points: [[20, 30], [60, 30]] });
const never = async () => {
  throw new Error("asked for a password");
};

describe("a PDF with its ink", () => {
  it("has it where the viewer shows it, also on turned and cropped pages", async () => {
    const doc = await PDFDocument.create();
    for (const angle of [0, 90, 180, 270]) {
      const page = doc.addPage([400, 600]);
      page.setRotation(degrees(angle));
      page.setCropBox(30, 50, 300, 500);
      if (angle === 90) page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    }
    const shown = await load(await doc.save());
    for (const [i, page] of doc.getPages().entries()) {
      const viewport = (await shown.getPage(i + 1)).getViewport({ scale: 1 });
      const [a, b, c, d, e, f] = toFile(page);
      const [x, y] = [20, 70];
      const [px, py] = viewport.convertToPdfPoint(x, y);
      expect(a * x + c * y + e).toBeCloseTo(px as number);
      expect(b * x + d * y + f).toBeCloseTo(py as number);
    }
  });
  it("keeps the pages, and ink for a missing page does no harm", async () => {
    const doc = await PDFDocument.create();
    doc.addPage().drawText("Hello");
    doc.addPage();
    const result = await load((await withInk(await doc.save(), [stroke(1), stroke(9)], never))!);
    expect(result.numPages).toBe(2);
    const page = await result.getPage(1);
    expect((await page.getTextContent()).items).toHaveLength(1);
    const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const { fnArray, argsArray } = await page.getOperatorList();
    expect(JSON.stringify(argsArray[fnArray.lastIndexOf(OPS.setGState)])).toContain("multiply");
  });
  it("opens protected files, and asks only when it has to", async () => {
    const make = async (userPassword: string) => {
      const doc = await PDFDocument.create();
      doc.addPage().drawText("Hello");
      await doc.encrypt({ userPassword, ownerPassword: "owner", permissions: {} });
      return doc.save();
    };
    expect(await withInk(await make(""), [stroke()], never)).toBeTruthy();
    const answers = ["wrong", "right"];
    const asked: boolean[] = [];
    const ask = async (again: boolean) => {
      asked.push(again);
      return answers.shift()!;
    };
    const result = (await withInk(await make("right"), [stroke()], ask))!;
    expect(asked).toEqual([false, true]);
    await expect(load(result)).rejects.toThrow(/password/i);
    expect((await (await (await load(result, "right")).getPage(1)).getTextContent()).items).toHaveLength(1);
    expect(await withInk(await make("right"), [stroke()], async () => null)).toBeNull();
  });
  it("reads colors and outlines", () => {
    expect(readColor("#f00").color).toMatchObject({ red: 1, green: 0 });
    expect(readColor("#00ff0080").opacity).toBeCloseTo(0.5, 1);
    expect(toOperators("M 1 2 Q 1.5,2 -3 4 5 6 7 8 L 1 2 Z").map(String)).toHaveLength(5);
    expect(() => toOperators("M 1 2 C 1 2 3 4 5 6")).toThrow();
  });
});
