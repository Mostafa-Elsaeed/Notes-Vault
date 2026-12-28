import { describe, expect, it } from "vitest";
import { moveTo } from "./arrange";

const items = [..."abcd"].map((id) => ({ id }));
const after = (id: string, target: string) => moveTo(items, id, target).map((x) => x.id).join("");

describe("moving an item to the place of another", () => {
  it("moves the others out of the way", () => {
    expect(after("a", "c")).toBe("bcad");
    expect(after("d", "b")).toBe("adbc");
    expect(after("a", "d")).toBe("bcda");
    expect(after("d", "a")).toBe("dabc");
  });

  it("changes nothing without another place", () => {
    expect(moveTo(items, "b", "b")).toBe(items);
    expect(moveTo(items, "x", "b")).toBe(items);
    expect(moveTo(items, "b", "x")).toBe(items);
  });
});
