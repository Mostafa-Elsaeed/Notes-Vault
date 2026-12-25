import { describe, expect, it } from "vitest";
import { editsBetween, mergeTexts } from "./merge";

const apply = (text: string, edits: { from: number; to: number; insert: string }[]) =>
  [...edits].reverse().reduce((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);

describe("mergeTexts", () => {
  const base = "# Trip\n\nPack the bags.\nBuy tickets.\nCall Sam.\n";

  it("keeps the changes of both", () => {
    const mine = base.replace("bags", "big bags");
    const theirs = base.replace("Call Sam.\n", "Call Sam at nine.\n- [ ] Passport\n");
    const both = "# Trip\n\nPack the big bags.\nBuy tickets.\nCall Sam at nine.\n- [ ] Passport\n";
    expect(mergeTexts(base, mine, theirs)).toBe(both);
    expect(mergeTexts(base, theirs, mine)).toBe(both);
  });

  it("keeps both in the same line and at the same place", () => {
    expect(mergeTexts("Buy milk and bread", "Buy oat milk and bread", "Buy milk and white bread")).toBe("Buy oat milk and white bread");
    expect(mergeTexts("a\n", "a\nmine\n", "a\ntheirs\n")).toBe("a\nmine\ntheirs\n");
  });

  it("takes a removal over, but not what was written next to it", () => {
    expect(mergeTexts(base, base.replace("Buy tickets.\n", ""), base.replace("Sam", "Tom"))).toBe("# Trip\n\nPack the bags.\nCall Tom.\n");
  });

  it("does not double what came back from the server", () => {
    // Saved, but the answer was lost; typed on since then.
    expect(mergeTexts("a ", "a hello there", "a hel")).toBe("a hello there");
    expect(mergeTexts("a ", "a hel", "a hello there")).toBe("a hello there");
    expect(mergeTexts(base, base + "same\n", base + "same\n")).toBe(base + "same\n");
  });

  it("handles unchanged sides, empty texts, other line ends and emoji", () => {
    expect(mergeTexts("a", "a", "b")).toBe("b");
    expect(mergeTexts("a", "b", "a")).toBe("b");
    expect(mergeTexts("", "x", "")).toBe("x");
    expect(mergeTexts("one\r\ntwo\r\n", "one\n2\n", "1\r\ntwo\r\n")).toBe("1\n2\n");
    expect(mergeTexts("😀 a", "😁 a", "😀 b")).toBe("😁 b");
  });

  it("finds edits that lead from one text to the other", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = ["a", "bb", "\n", " ", "😀", "😁", "x\n", "bb "];
    const text = () => Array.from({ length: random(14) }, () => words[random(words.length)]).join("");
    for (let i = 0; i < 3000; i++) {
      const [a, b, c] = [text(), text(), text()];
      expect(apply(a, editsBetween(a, b))).toBe(b);
      const merged = mergeTexts(a, b, c);
      expect(merged.isWellFormed()).toBe(true);
    }
  });
});
