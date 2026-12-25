import { ChangeSet, Text } from "@codemirror/state";
import { commonLengths } from "./diff";

// Brings together what two devices typed in the same note. Nothing that either of them wrote is lost.

export interface Edit {
  from: number;
  to: number;
  insert: string;
}

const isHigh = (code: number) => code >= 0xd800 && code < 0xdc00;
const isLow = (code: number) => code >= 0xdc00 && code < 0xe000;

/** The changes that turn `a` into `b`, by lines, and by words within a changed line. */
export function editsBetween(a: string, b: string): Edit[] {
  const edits: Edit[] = [];
  compare(a, b, 0, edits);
  return edits;
}

function compare(a: string, b: string, offset: number, edits: Edit[]) {
  if (a === b) return;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  // Never between the two halves of an emoji.
  if (start > 0 && isHigh(a.charCodeAt(start - 1))) start--;
  if (endA < a.length && isLow(a.charCodeAt(endA))) {
    endA++;
    endB++;
  }

  const left = a.slice(start, endA);
  const right = b.slice(start, endB);
  const from = offset + start;
  for (const parts of [/(?<=\n)/, /(?<=\s)(?=\S)|(?<=\S)(?=\s)/]) {
    const x = left.split(parts);
    const y = right.split(parts);
    const common = left && right && commonLengths(x, y);
    if (!common || common(0, 0) === 0) continue;
    let i = 0;
    let j = 0;
    let at = from;
    let removed = "";
    let added = "";
    const flush = () => {
      if (removed || added) compare(removed, added, at - removed.length, edits);
      removed = added = "";
    };
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        flush();
        at += x[i].length;
        i++;
        j++;
      } else if (j >= y.length || (i < x.length && common(i + 1, j) >= common(i, j + 1))) {
        removed += x[i];
        at += x[i++].length;
      } else added += y[j++];
    }
    flush();
    return;
  }
  edits.push({ from, to: offset + endA, insert: right });
}

const unix = (text: string) => text.replace(/\r\n?/g, "\n");

/**
 * What a text becomes when `mine` and `theirs` were both made from `base`. Where both wrote at the same place, mine comes
 * first. The same change on both sides counts once: when a connection breaks, a saved text can come back as someone else's.
 */
export function mergeTexts(base: string, mine: string, theirs: string): string {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  base = unix(base);
  mine = unix(mine);
  theirs = unix(theirs);
  const here = editsBetween(base, mine);
  const there = editsBetween(base, theirs).flatMap((edit) => {
    const same = here.find((x) => x.from === edit.from && x.to === edit.to);
    if (same?.insert.startsWith(edit.insert)) return [];
    if (same && edit.insert.startsWith(same.insert)) return [{ from: edit.to, to: edit.to, insert: edit.insert.slice(same.insert.length) }];
    return [edit];
  });
  const ours = ChangeSet.of(here, base.length);
  const others = ChangeSet.of(there, base.length);
  return ours.compose(others.map(ours)).apply(Text.of(base.split("\n"))).toString();
}
