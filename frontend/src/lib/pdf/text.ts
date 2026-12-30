import { loadPdfLibrary, PDF_PARTS } from "./library";

/** The text of a PDF, page by page. Empty for one that is only pictures. @param most Stops after so many characters */
export async function pdfText(data: Uint8Array, most: number): Promise<string> {
  const library = await loadPdfLibrary();
  const task = library.getDocument({ data, ...PDF_PARTS });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    let length = 0;
    for (let n = 1; n <= doc.numPages && length < most; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("").trim();
      if (!text) continue;
      pages.push(`Page ${n}:\n${text}`);
      length += text.length;
    }
    return pages.join("\n\n");
  } finally {
    void task.destroy();
  }
}
