import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";

const show = (before: string, after: string) =>
  diffLines(before, after).map((l) => ({ same: " ", removed: "-", added: "+" })[l.type] + l.text);

describe("diffLines", () => {
  it("marks added, removed and unchanged lines", () => {
    expect(show("a\nb\nc\nd", "a\nc\nx\nd")).toEqual([" a", "-b", " c", "+x", " d"]);
  });

  it("handles equal and empty text", () => {
    expect(show("a\nb", "a\nb")).toEqual([" a", " b"]);
    expect(show("", "a")).toEqual(["-", "+a"]);
  });

  it("does not count a line twice when lines repeat", () => {
    expect(show("a\na", "a\na\na")).toEqual([" a", " a", "+a"]);
  });

  it("shows huge rewrites as one replaced block", () => {
    const lines = (prefix: string) => Array.from({ length: 2500 }, (_, i) => prefix + i).join("\n");
    const result = diffLines(lines("a"), lines("b"));
    expect(result.slice(0, 2500).every((l) => l.type === "removed")).toBe(true);
    expect(result).toHaveLength(5000);
  });
});
