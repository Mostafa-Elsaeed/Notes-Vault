import { describe, expect, it } from "vitest";
import { NOTHING, outermost, rangeTo, togglePath } from "./selection";

const list = ["A", "A/x.md", "A/y.md", "b.md", "c.md", "d.md"];

describe("picking in the file list", () => {
  it("adds and takes away single ones", () => {
    const two = togglePath(togglePath(NOTHING, "b.md"), "d.md");
    expect(two).toEqual({ paths: ["b.md", "d.md"], anchor: "d.md" });
    expect(togglePath(two, "B.md").paths).toEqual(["d.md"]);
  });

  it("takes everything between two, in both directions, from the same start", () => {
    const down = rangeTo({ paths: [], anchor: "b.md" }, "d.md", list);
    expect(down).toEqual({ paths: ["b.md", "c.md", "d.md"], anchor: "b.md" });
    expect(rangeTo(down, "A/y.md", list)).toEqual({ paths: ["A/y.md", "b.md"], anchor: "b.md" });
  });

  it("adds a range to what is picked", () => {
    expect(rangeTo({ paths: ["A/x.md", "c.md"], anchor: "c.md" }, "d.md", list, true).paths).toEqual(["A/x.md", "c.md", "d.md"]);
  });

  it("starts at the clicked one when the start is out of sight", () => {
    expect(rangeTo({ paths: [], anchor: "gone.md" }, "c.md", list)).toEqual({ paths: ["c.md"], anchor: "c.md" });
    expect(rangeTo(NOTHING, "c.md", list).paths).toEqual(["c.md"]);
  });

  it("leaves out what goes along with its folder", () => {
    expect(outermost(["A/x.md", "a", "Ab.md", "b.md"])).toEqual(["a", "Ab.md", "b.md"]);
  });
});
