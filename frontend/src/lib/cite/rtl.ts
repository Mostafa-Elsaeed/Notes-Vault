// Many PDFs hold Arabic and Hebrew the way it is drawn: from left to right, in pieces as small as a letter, with a character
// for each shape a letter can have. Read in that order the text is backwards, so it is put together by where the pieces are.

export interface Piece {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g;
const LTR = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/gu;
const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0;

export const hasRtl = (text: string) => text.search(RTL) >= 0;

/** The lines of a text, each in reading order. */
export function arrange(pieces: Piece[]): string {
  const lines: Piece[][] = [];
  for (const piece of pieces) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    const shared = last ? Math.min(last.bottom, piece.bottom) - Math.max(last.top, piece.top) : 0;
    if (last && shared > 0.5 * Math.min(last.bottom - last.top, piece.bottom - piece.top)) line!.push(piece);
    else lines.push([piece]);
  }
  return lines.map(readLine).join("\n");
}

function readLine(line: Piece[]) {
  const whole = line.map((p) => p.text).join("");
  if (count(whole, RTL) <= count(whole, LTR)) return whole;
  const sorted = [...line].sort((a, b) => b.right - a.right);
  const wide = 0.25 * Math.max(...line.map((p) => p.bottom - p.top));
  let text = "";
  let edge = Infinity;
  for (let i = 0; i < sorted.length; ) {
    // Numbers and Latin words within the line go from left to right.
    let end = i;
    if (isLtr(sorted[i])) for (let k = i + 1; k < sorted.length && !hasRtl(sorted[k].text); k++) if (isLtr(sorted[k])) end = k;
    const run = sorted.slice(i, end + 1).reverse();
    if (edge - run.at(-1)!.right > wide && text) text += " ";
    run.forEach((piece, k) => {
      if (k > 0 && piece.left - run[k - 1].right > wide) text += " ";
      text += piece.text;
    });
    edge = run[0].left;
    i = end + 1;
  }
  return text.replace(/[\uFB1D-\uFDFF\uFE70-\uFEFC]/g, (c) => c.normalize("NFKC")).replace(/ +/g, " ");
}

const isLtr = (piece: Piece) => !hasRtl(piece.text) && /[\p{L}\p{N}]/u.test(piece.text);

/** The selected text of a PDF's text layer. */
export function readRange(range: Range): string {
  const root = range.commonAncestorContainer;
  if (root.nodeType === 3) return range.toString();
  const walker = root.ownerDocument!.createTreeWalker(root, 4 /* text */);
  const pieces: Piece[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!range.intersectsNode(node)) continue;
    const text = node.data.slice(node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : undefined);
    if (!text) continue;
    const { left, right, top, bottom } = node.parentElement!.getBoundingClientRect();
    pieces.push({ text, left, right, top, bottom });
  }
  return arrange(pieces);
}
