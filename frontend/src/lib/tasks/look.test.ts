import { beforeEach, expect, it } from "vitest";
import { createLook, type PageKind } from "./look";

const first: { kind: PageKind; place: string } = { kind: "list", place: "/all" };
beforeEach(() => localStorage.clear());

it("keeps the way of each tile, and starts a new one like the last", () => {
  const look = createLook("t", first);
  look.set("a", { kind: "board" });
  look.set("b", { place: "Home" });
  expect(look.get("a")).toEqual({ kind: "board", place: "/all" });
  expect(look.get("b")).toEqual({ kind: "board", place: "Home" });
  look.set("a", { kind: "calendar" });
  expect(look.get("b").kind).toBe("board");
  expect(look.get("new").kind).toBe("calendar");
});

it("is the same after opening the app again, also with what was kept before there were tiles", () => {
  localStorage.setItem("t", JSON.stringify({ kind: "matrix" }));
  createLook("t", first).set("a", { place: "Home" });
  expect(createLook("t", first).get("a")).toEqual({ kind: "matrix", place: "Home" });
});

it("forgets old tiles", () => {
  const look = createLook("t", first);
  for (let i = 0; i < 30; i++) look.set(`tile ${i}`, { kind: "board" });
  expect(Object.keys(JSON.parse(localStorage.getItem("t")!).tiles)).toHaveLength(20);
});
