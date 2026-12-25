// Finds and marks passages in a document. Spaces, line breaks, hyphens and capitals do not count: a PDF breaks words over
// lines, and a page may show its text in other letters than it is written with.

import { type Place, shorten } from "./place";

const SKIPPED = "script, style, noscript, template, title, textarea, select, .endOfContent";
const IGNORED = /[\s\u00AD\u200B-\u200F\u2060\uFEFF\u2010\u2011-]/;

/** One character as it is compared: "ﬁ" is "fi", and the shapes of an Arabic letter are all that letter. */
const same = (c: string) => (IGNORED.test(c) ? "" : c.normalize("NFKC").toLowerCase());
const bare = (text: string) => text.split("").map(same).join("");
const BLOCK = "address, article, aside, blockquote, body, dd, div, dt, figcaption, h1, h2, h3, h4, h5, h6, li, main, p, pre, section, td, th, tr";

interface Index {
  text: string;
  nodes: Text[];
  /** For each character of `text`: its node, and where it is in that node. */
  node: number[];
  at: number[];
  /** For each node: whether there is a space or a new line before it. */
  apart: boolean[];
}

function index(root: Element): Index {
  const nodes: Text[] = [];
  const node: number[] = [];
  const at: number[] = [];
  const apart: boolean[] = [];
  const parts: string[] = [];
  let space = false;
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* text */);
  while (walker.nextNode()) {
    const current = walker.currentNode as Text;
    const parent = current.parentElement;
    // A mark inside a drawing would make its text disappear.
    if (!parent || parent.namespaceURI !== "http://www.w3.org/1999/xhtml" || parent.closest(SKIPPED)) continue;
    const data = current.data;
    let kept = "";
    for (let i = 0; i < data.length; i++) {
      const lower = same(data[i]);
      kept += lower;
      for (let k = 0; k < lower.length; k++) {
        node.push(nodes.length);
        at.push(i);
      }
    }
    if (!kept) {
      space ||= data !== "";
      continue;
    }
    apart.push(space || (nodes.length > 0 && breaks(nodes.at(-1)!, current)));
    space = false;
    nodes.push(current);
    parts.push(kept);
  }
  return { text: parts.join(""), nodes, node, at, apart };
}

/** Whether a text starts on a new line after another one. */
function breaks(before: Text, node: Text) {
  const block = node.parentElement!.closest(BLOCK);
  if (before.parentElement!.closest(BLOCK) !== block) return true;
  for (let el: Node | null = node; el && el !== block && !el.contains(before); el = el.parentNode) {
    if (el.previousSibling?.nodeName === "BR") return true;
  }
  return false;
}

/** From the first character to after the last, in the text of the index. */
function locate(text: string, place: Place): [number, number] | null {
  const quote = bare(place.quote ?? "");
  if (!quote) return null;
  let from = -1;
  for (let n = place.nth ?? 1; n > 0; n--) {
    const next = text.indexOf(quote, from + 1);
    // One like it further up is gone: better the last of them than none.
    if (next < 0) break;
    from = next;
  }
  if (from < 0) return null;
  const end = bare(place.end ?? "");
  if (!end) return [from, from + quote.length];
  const last = text.indexOf(end, from + quote.length);
  // In a PDF the passage may go on on the next page.
  if (last < 0) return [from, place.page ? text.length : from + quote.length];
  return [from, last + end.length];
}

/** Describes a selection so that it can be found again; null when it has no text. */
export function describe(root: Element, range: Range, page?: number): Place | null {
  const all = index(root);
  let from = -1;
  let to = -1;
  let start = 0;
  let end = 0;
  for (let i = 0; i < all.node.length; i++) {
    const node = all.nodes[all.node[i]];
    if (all.node[i] !== all.node[i - 1]) {
      const inside = range.intersectsNode(node);
      start = inside ? (node === range.startContainer ? range.startOffset : 0) : Infinity;
      end = node === range.endContainer ? range.endOffset : Infinity;
    }
    if (all.at[i] < start || all.at[i] >= end) continue;
    if (from < 0) from = i;
    to = i + 1;
  }
  if (from < 0) return null;

  let raw = "";
  let spaced = false;
  for (let i = from; i < to; ) {
    const n = all.node[i];
    let last = i;
    while (last + 1 < to && all.node[last + 1] === n) last++;
    const { data } = all.nodes[n];
    raw += `${raw && (spaced || all.apart[n] || /^\s/.test(data)) ? " " : ""}${data.slice(all.at[i], all.at[last] + 1)}`;
    spaced = /\s$/.test(data);
    i = last + 1;
  }

  const numbered = (place: Place): Place => {
    const quote = bare(place.quote!);
    let nth = 1;
    for (let i = all.text.indexOf(quote); i >= 0 && i < from; i = all.text.indexOf(quote, i + 1)) nth++;
    return { ...(page ? { page } : {}), ...place, ...(nth > 1 ? { nth } : {}) };
  };
  const short = numbered(shorten(raw));
  const found = locate(all.text, short);
  // The last words also come earlier in the passage: only the whole of it is clear.
  return found?.[0] === from && found[1] === to ? short : numbered({ quote: raw.replace(/\s+/g, " ").trim() });
}

const MARK = "nv-quote";

/** Marks the places, and tells which were found. Marks from before are replaced. */
export function mark(root: Element, places: Place[]): boolean[] {
  for (const old of root.querySelectorAll(`mark.${MARK}`)) {
    const parent = old.parentNode!;
    old.replaceWith(...old.childNodes);
    parent.normalize();
  }
  if (places.length === 0) return [];
  const all = index(root);
  const found: boolean[] = [];
  /** For each character: the place it belongs to. */
  const owner = new Map<number, number>();
  places.forEach((place, p) => {
    const at = locate(all.text, place);
    found.push(at !== null);
    for (let i = at?.[0] ?? 0; i < (at?.[1] ?? 0); i++) if (!owner.has(i)) owner.set(i, p);
  });

  // From the end, because a text node keeps its beginning when it is split.
  const chars = [...owner.keys()].sort((a, b) => b - a);
  for (let i = 0; i < chars.length; ) {
    const last = chars[i];
    const place = owner.get(last)!;
    const n = all.node[last];
    let first = last;
    i++;
    while (i < chars.length && chars[i] === first - 1 && all.node[chars[i]] === n && owner.get(chars[i]) === place) first = chars[i++];
    const node = all.nodes[n];
    let end = all.at[last] + 1;
    // The spaces between the words of a passage belong to it, too.
    if (owner.get(last + 1) === place) end = all.node[last + 1] === n ? end : node.data.length;
    const start = owner.get(first - 1) === place && all.node[first - 1] !== n ? 0 : all.at[first];
    const piece = node.splitText(start);
    piece.splitText(end - start);
    const el = root.ownerDocument.createElement("mark");
    el.className = MARK;
    el.dataset.place = String(place);
    piece.replaceWith(el);
    el.append(piece);
  }
  return found;
}

/** Brings a marked place into view. */
export function reveal(root: Element, place: number) {
  const marks = [...root.querySelectorAll<HTMLElement>(`mark.${MARK}[data-place="${place}"]`)];
  marks[0]?.scrollIntoView({ block: "center" });
  for (const el of marks) el.classList.add("is-shown");
  setTimeout(() => marks.forEach((el) => el.classList.remove("is-shown")), 1600);
  return marks.length > 0;
}
