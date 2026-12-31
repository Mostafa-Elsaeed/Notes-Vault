import { expect, it } from "vitest";
import { calledShort, keyOf, knownOf, lastUsed, layoutsIn, learned, movedFavourite, NOTHING, ownAfterRename, shortNameProblem, type Used, usedAfterRename, weightOf, withFavourite, withLayout, withoutLayout, withShortName, withTyped, withUse } from "./promptOwn";

const DAY = 24 * 60 * 60 * 1000;
const file = (id: string, vault = "v1") => keyOf({ kind: "file", vault, id });
const command = (id: string) => keyOf({ kind: "command", id });

it("writes and reads what something is", () => {
  for (const known of [
    { kind: "command", id: "tiles:go-left" },
    { kind: "file", vault: "v1", id: "Trips to do/Rome 2.md" },
    { kind: "habits", vault: "v1", id: ":Morning run" },
  ] as const)
    expect(knownOf(keyOf(known))).toEqual(known);
  expect(knownOf("something else")).toBeNull();
});

it("puts favourites in an order, past those that cannot be seen", () => {
  const own = ["a", "other vault", "b", "c"].reduce((o, k) => withFavourite(o, k, true), NOTHING);
  const shown = ["a", "b", "c"];
  expect(movedFavourite(own, "b", -1, shown).favourites).toEqual(["b", "other vault", "a", "c"]);
  expect(movedFavourite(own, "a", -1, shown)).toBe(own);
  expect(movedFavourite(own, "c", 1, shown)).toBe(own);
  expect(withFavourite(own, "a", false).favourites).toEqual(["other vault", "b", "c"]);
});

it("gives a short name to one thing only", () => {
  const own = withShortName(withShortName(NOTHING, "a", " TD "), "b", "x");
  expect([calledShort(own, "td"), calledShort(own, "t"), calledShort(own, "")]).toEqual([["a"], [], []]);
  expect(withShortName(own, "b", "td").names).toEqual({ b: "td" });
  expect(withShortName(own, "a", "").names).toEqual({ b: "x" });
  expect([shortNameProblem("td"), shortNameProblem("two words"), shortNameProblem("x".repeat(21))].map(Boolean)).toEqual([false, true, true]);
});

it("learns what is meant by a few letters", () => {
  let used: Used = {};
  used = withUse(used, "theme", "to", 0);
  used = withUse(used, "today", "tod", 1);
  expect([learned(used, "to", 2), learned(used, "tod", 2), learned(used, "x", 2), learned(used, " ", 2)]).toEqual([["theme", "today"], ["today"], [], []]);
  for (let i = 0; i < 4; i++) used = withUse(used, "today", "TO ", 3 + i);
  expect(learned(used, "to", 9)[0]).toBe("today");
});

it("forgets slowly", () => {
  let used: Used = {};
  for (let i = 0; i < 3; i++) used = withUse(used, "old", "a", i);
  for (let i = 0; i < 2; i++) used = withUse(used, "new", "a", 60 * DAY + i);
  expect(learned(used, "a", 60 * DAY + 5)).toEqual(["new", "old"]);
  expect(weightOf(used, "old", 14 * DAY)).toBeCloseTo(1.5, 1);
  expect(lastUsed(used)).toEqual(["new", "old"]);
});

it("does not grow without an end", () => {
  let used: Used = {};
  for (let i = 0; i < 320; i++) used = withUse(used, `k${i}`, "", i);
  expect([Object.keys(used).length, "k0" in used, "k319" in used]).toEqual([300, false, true]);
  for (let i = 0; i < 20; i++) used = withUse(used, "k319", `text ${i}`, 400 + i);
  expect(Object.keys(used.k319.typed).length).toBe(8);
});

it("follows files and folders to their new names, in their own vault", () => {
  const own = { favourites: [file("Trips/Rome.md"), file("Trips/Rome.md", "v2"), command("x")], names: { [file("Trips/Rome.md")]: "r" } };
  const after = ownAfterRename(own, "v1", { kind: "file", from: "Trips", to: "Travel" });
  expect(after).toEqual({ favourites: [file("Travel/Rome.md"), file("Trips/Rome.md", "v2"), command("x")], names: { [file("Travel/Rome.md")]: "r" } });
  expect(ownAfterRename(own, "v1", { kind: "file", from: "Trip", to: "Travel" })).toBe(own);
  const used = withUse({}, file("Trips/Rome.md"), "ro", 1);
  expect(learned(usedAfterRename(used, "v1", { kind: "file", from: "Trips/Rome.md", to: "Trips/Naples.md" }), "ro", 1)).toEqual([file("Trips/Naples.md")]);
});

it("keeps layouts with a name, which follow their files", () => {
  const layout = { vault: "v1", name: "Work", tiles: "0", paths: ["Trips/Rome.md", null] };
  let own = withLayout(withLayout(NOTHING, layout), { ...layout, vault: "v2" });
  own = withLayout(own, { ...layout, name: "work", tiles: { dir: "row", share: 0.5, a: "0", b: "1" } });
  expect([own.layouts!.length, layoutsIn(own, "v1").map((l) => l.name)]).toEqual([2, ["work"]]);
  own = ownAfterRename(own, "v1", { kind: "file", from: "Trips", to: "Travel" });
  expect(own.layouts!.map((l) => l.paths[0])).toEqual(["Travel/Rome.md", "Trips/Rome.md"]);
  const key = keyOf({ kind: "layout", vault: "v1", id: "work" });
  expect(withoutLayout(withShortName(withFavourite(own, key, true), key, "w"), layoutsIn(own, "v1")[0])).toEqual({ favourites: [], names: {}, layouts: [own.layouts![1]] });
});

it("remembers what was typed, once each", () => {
  expect(["a", "b ", "a", " "].reduce(withTyped, [] as string[])).toEqual(["a", "b"]);
});

it("lets the favourite of a list follow, and leaves lists of the other kind alone", () => {
  const list = (kind: "tasks" | "habits", id: string) => keyOf({ kind, vault: "v1", id });
  const own = { favourites: [list("tasks", "Home"), list("tasks", "Home/Garden"), list("habits", ":Home"), list("tasks", "/today")], names: { [list("tasks", "Home")]: "h" } };
  const after = ownAfterRename(own, "v1", { kind: "tasks", from: "Home", to: "House" });
  expect(after).toEqual({ favourites: [list("tasks", "House"), list("tasks", "House/Garden"), list("habits", ":Home"), list("tasks", "/today")], names: { [list("tasks", "House")]: "h" } });
});
