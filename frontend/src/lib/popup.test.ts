import { describe, expect, it } from "vitest";
import { findTyped, moveTo, placeAt, placeBeside, placeBy } from "./popup";

const view = { width: 1000, height: 600 };

describe("the place of a list", () => {
  it("is at the mouse, but never outside", () => {
    expect(placeAt({ x: 100, y: 50 }, { width: 200, height: 300 }, view)).toMatchObject({ left: 100, top: 50 });
    expect(placeAt({ x: 990, y: 590 }, { width: 200, height: 300 }, view)).toMatchObject({ left: 792, top: 292 });
    expect(placeAt({ x: 5, y: 5 }, { width: 200, height: 900 }, view)).toMatchObject({ left: 8, top: 8, maxHeight: 584 });
  });

  it("is under a field, as wide as it is", () => {
    expect(placeBy({ left: 50, top: 100, bottom: 130, width: 300 }, { width: 120, height: 200 }, view)).toMatchObject({ left: 50, top: 134, width: 300, up: false });
  });

  it("is above a field at the bottom", () => {
    expect(placeBy({ left: 50, top: 500, bottom: 530, width: 100 }, { width: 120, height: 200 }, view)).toMatchObject({ top: 296, width: 120, up: true });
  });

  it("scrolls when there is no room for all of it", () => {
    const long = { width: 120, height: 2000 };
    expect(placeBy({ left: 50, top: 100, bottom: 130, width: 100 }, long, view).maxHeight).toBe(380);
    expect(placeBy({ left: 950, top: 200, bottom: 230, width: 100 }, long, { width: 1000, height: 400 })).toMatchObject({ left: 872, top: 8, maxHeight: 188, up: true });
  });
});

describe("the place of a panel", () => {
  const button = { left: 4, top: 200, bottom: 230, width: 30 };
  it("is beside its button, towards the middle", () => {
    expect(placeBeside(button, { width: 300, height: 300 }, view)).toMatchObject({ left: 42, top: 200 });
    expect(placeBeside({ ...button, left: 966 }, { width: 300, height: 300 }, view)).toMatchObject({ left: 658, top: 200 });
  });

  it("moves up when it would not fit, and never leaves the screen", () => {
    expect(placeBeside({ ...button, top: 500 }, { width: 300, height: 300 }, view)).toMatchObject({ top: 292 });
    expect(placeBeside(button, { width: 300, height: 900 }, view)).toMatchObject({ top: 8, maxHeight: 584 });
  });
});

describe("the keyboard", () => {
  const names = ["Open", undefined, "Rename", "Remove", "Copy"];

  it("goes around, past separators", () => {
    expect(moveTo("ArrowDown", -1, names)).toBe(0);
    expect(moveTo("ArrowDown", 0, names)).toBe(2);
    expect(moveTo("ArrowDown", 4, names)).toBe(0);
    expect(moveTo("ArrowUp", 2, names)).toBe(0);
    expect(moveTo("ArrowUp", -1, names)).toBe(4);
    expect(moveTo("End", 0, names)).toBe(4);
    expect(moveTo("Home", 4, names)).toBe(0);
    expect(moveTo("x", 0, names)).toBeNull();
    expect(moveTo("ArrowDown", -1, [])).toBeNull();
  });

  it("finds what is typed", () => {
    expect(findTyped("r", 0, names)).toBe(2);
    expect(findTyped("rr", 2, names)).toBe(3);
    expect(findTyped("rem", 2, names)).toBe(3);
    expect(findTyped("c", 4, names)).toBe(4);
    expect(findTyped("z", 0, names)).toBeNull();
  });
});
