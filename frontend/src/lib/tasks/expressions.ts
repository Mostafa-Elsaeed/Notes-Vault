// "@Repeat:1d" and "^every:10m" are short to write and not nice to read. Once one is finished, the entry field shows what it means
// instead, and gives it back to be changed.

import { parseQuick } from "./quick";

export type ExpressionKind = "repeat" | "remind";
/** What was written, by what it is for. */
export type Expressions = Partial<Record<ExpressionKind, string>>;

/** Only those with numbers and units: "@every monday" can be read as it is. */
const FINISHED = /(?:^|\s)([@^](?:\p{L}+:)?(?:every[: ])?(?:\d{1,4}\p{L}{1,2})+) $/iu;

/** The expression that ends before the cursor, with a space after it, and the text without it. */
export function takeExpression(text: string, cursor: number): { kind: ExpressionKind; written: string; text: string; cursor: number } | null {
  const written = FINISHED.exec(text.slice(0, cursor))?.[1];
  if (!written) return null;
  const [mark, ...others] = parseQuick(written, new Date(), { symbolsOnly: true }).marks;
  if (!mark || others.length || (mark.kind !== "repeat" && mark.kind !== "remind") || mark.from !== 0 || mark.to !== written.length) return null;
  const from = cursor - written.length - 1;
  return { kind: mark.kind, written, text: text.slice(0, from) + text.slice(cursor).trimStart(), cursor: from };
}

/** The text with what was taken out of it, to be understood as a whole. */
export const withExpressions = (text: string, taken: Expressions) => [text, ...Object.values(taken)].join(" ");
