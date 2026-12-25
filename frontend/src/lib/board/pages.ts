// How an endless whiteboard is divided into the pages of a PDF.

export type Span = [left: number, top: number, right: number, bottom: number];

export interface Sheets {
  /** In points */
  width: number;
  height: number;
  /** Points for a unit of the board */
  scale: number;
  margin: number;
  left: number;
  /** The part of the board on each page, from top to bottom */
  pages: { top: number; bottom: number }[];
}

const A4 = { short: 595.28, long: 841.89 };
const MARGIN = 28;
/** A unit of the board is a pixel. */
const FULL = 0.75;
/** Smaller than this, handwriting is hard to read on paper. */
const SMALLEST = 0.25;

/** @param all Where the elements are; at least one */
export function layOut(all: Span[]): Sheets {
  const left = Math.min(...all.map((s) => s[0]));
  const top = Math.min(...all.map((s) => s[1]));
  const width = Math.max(1, Math.max(...all.map((s) => s[2])) - left);
  const height = Math.max(1, Math.max(...all.map((s) => s[3])) - top);
  const short = A4.short - 2 * MARGIN;
  const long = A4.long - 2 * MARGIN;

  const upright = Math.min(FULL, short / width);
  const lying = Math.min(FULL, long / width, short / height);
  if (width > height && lying > Math.min(upright, long / height) && lying >= SMALLEST)
    return { width: A4.long, height: A4.short, scale: lying, margin: MARGIN, left, pages: [{ top, bottom: top + height }] };
  if (upright >= SMALLEST) return { width: A4.short, height: A4.long, scale: upright, margin: MARGIN, left, pages: divide(all, top, top + height, long / upright) };

  // Too much for paper: one page as large as the board. (Longer than 14400 points is not allowed.)
  const scale = Math.min(FULL, (14400 - 2 * MARGIN) / Math.max(width, height));
  return { width: width * scale + 2 * MARGIN, height: height * scale + 2 * MARGIN, scale, margin: MARGIN, left, pages: [{ top, bottom: top + height }] };
}

/** Ends a page between two lines of handwriting, if there is such a place in its last part. */
function divide(all: Span[], top: number, bottom: number, room: number) {
  const pages: Sheets["pages"] = [];
  while (bottom - top > room + 0.01) {
    let best = top + room;
    let fewest = Infinity;
    for (let i = 0; i <= 60 && fewest; i++) {
      const at = top + room * (1 - i / 200);
      const cut = all.filter((s) => s[1] < at && s[3] > at).length;
      if (cut < fewest) {
        fewest = cut;
        best = at;
      }
    }
    pages.push({ top, bottom: best });
    // The next page starts with something, not with the empty space before it.
    const next = Math.min(...all.filter((s) => s[3] > best).map((s) => s[1]));
    top = Math.max(best, next);
  }
  pages.push({ top, bottom });
  return pages;
}
