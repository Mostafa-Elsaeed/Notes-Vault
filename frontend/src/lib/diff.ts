export interface DiffLine {
  type: "same" | "removed" | "added";
  text: string;
}

/** Above this many table cells the changed part is shown as one replaced block instead of being compared. */
const MAX_CELLS = 4_000_000;

/** Tells the length of the longest common subsequence of a[i..] and b[j..]; null when they are too long to compare. */
export function commonLengths(a: string[], b: string[]): ((i: number, j: number) => number) | null {
  if (a.length * b.length > MAX_CELLS) return null;
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] =
        a[i] === b[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  return (i, j) => common[i * width + j];
}

/** What is left without the same beginning and the same end, of two texts or two lists of lines. */
export function changedPart(a: ArrayLike<string>, b: ArrayLike<string>) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return { start, endA, endB };
}

/** Line-by-line difference between two versions of a note (longest common subsequence). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const { start, endA, endB } = changedPart(a, b);

  const line = (type: DiffLine["type"]) => (text: string): DiffLine => ({ type, text });
  return [
    ...a.slice(0, start).map(line("same")),
    ...diffMiddle(a.slice(start, endA), b.slice(start, endB), line),
    ...a.slice(endA).map(line("same")),
  ];
}

function diffMiddle(a: string[], b: string[], line: (type: DiffLine["type"]) => (text: string) => DiffLine): DiffLine[] {
  const common = commonLengths(a, b);
  if (!common) return [...a.map(line("removed")), ...b.map(line("added"))];

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      result.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (common(i + 1, j) >= common(i, j + 1)) {
      result.push({ type: "removed", text: a[i++] });
    } else {
      result.push({ type: "added", text: b[j++] });
    }
  }
  return [...result, ...a.slice(i).map(line("removed")), ...b.slice(j).map(line("added"))];
}
