import { expect, it } from "vitest";
import { changedBy, fuzzyScore, hasSymbol, isFinished, matchesWords, readPrompt, shaped, shapeIn, sumOf, tilesIn } from "./prompt";
import { parseTask } from "./tasks/format";
import { parseQuick } from "./tasks/quick";
import { symbolAt } from "./tasks/suggest";

it("understands the first word", () => {
  expect(readPrompt("habit Read every day")).toEqual({ doing: "habit", rest: "Read every day", from: 6 });
  expect(readPrompt("Task: Call Omar")).toEqual({ doing: "task", rest: "Call Omar", from: 6 });
  expect(["tasks", "task", "task ", "Buy milk", "notes about it", "constructor x"].map((t) => readPrompt(t).doing)).toEqual([null, null, null, null, null, null]);
});

it("knows a task by its symbols", () => {
  const has = (text: string) => hasSymbol(text, parseQuick(text).marks);
  expect(["Buy milk @tomorrow", "Buy milk !high", "Buy ~Home"].map(has)).toEqual([true, true, true]);
  expect(["Buy milk tomorrow", "Open settings"].map(has)).toEqual([false, false]);
});

it("does sums", () => {
  expect(["12*3", "= 10/4", "=round(10/3, 2)", "(2+3)*4", "1,200 + 300"].map(sumOf)).toEqual(["36", "2.5", "3.33", "20", "1500"]);
  expect(["12", "2026-12-30", "30/12/2026", "30/12", "=", "=nothing", "C+D", "555-1234"].map(sumOf)).toEqual(Array(8).fill(null));
});

it("finds commands by the starts of their words", () => {
  const name = "Files: Show or hide the hidden folders";
  expect(["show hidden", "hid fold", "files"].map((q) => matchesWords(q, name))).toEqual([true, true, true]);
  expect(["show milk", "", "older"].map((q) => matchesWords(q, name))).toEqual([false, false, false]);
});

it("completes only what is not finished", () => {
  const done = (text: string) => isFinished(symbolAt(text, text.length)!, parseQuick(text, new Date(), { lists: ["Home"] }).marks, ["Home"]);
  expect(["a ~Ho", "a ~", "a !hi", "a @"].map(done)).toEqual([false, false, false, false]);
  expect(["a ~Home", "a ~Work", "a !high", "a @tomorrow"].map(done)).toEqual([true, true, true, true]);
});

it("offers what is there after some words", () => {
  expect(["done ", "done mil", "done", "rename ", "delete x"].map((t) => readPrompt(t).doing)).toEqual(["done", "done", null, null, "delete"]);
});

it("changes only what was written about a task", () => {
  const task = { ...parseTask("Call Omar #work"), due: "2026-12-30", priority: "low" as const };
  const change = (text: string) => changedBy(task, parseQuick(text, new Date(2026, 11, 30)));
  expect(change("!high 5pm")).toEqual({ ...task, priority: "high", time: "17:00", due: change("!high 5pm").due });
  expect(change("@tomorrow")).toMatchObject({ body: "Call Omar #work", due: "2026-12-31", priority: "low" });
  expect(change("Call Sara").body).toBe("Call Sara");
  expect([change("#home").body, change("#work").body]).toEqual(["Call Omar #work #home", "Call Omar #work"]);
});

it("reads which notes go in which tile", () => {
  expect(tilesIn("Ant | Rome, Tasks")?.map((c) => c.map((t) => t.name))).toEqual([["Ant"], ["Rome", "Tasks"]]);
  const text = "Ant |  Rome,Tasks";
  for (const { name, from, to } of tilesIn(text)!.flat()) expect(text.slice(from, to)).toBe(name);
  expect([tilesIn("Ant, Rome"), tilesIn("Ant |")?.[1][0]]).toEqual([null, { name: "", from: 5, to: 5 }]);
});

it("reads the shape of the tiles", () => {
  expect(["3 columns", "two rows", "grid", "tiles main", "4 grid"].map(shapeIn)).toEqual([
    { shape: "columns", count: 3 },
    { shape: "rows", count: 2 },
    { shape: "grid", count: null },
    { shape: "main", count: null },
    { shape: "grid", count: 4 },
  ]);
  expect(["1 column", "grid paper", "columns of Rome"].map(shapeIn)).toEqual([null, null, null]);
  expect([shaped([1, 2, 3], "columns"), shaped([1, 2, 3], "rows"), shaped([1, 2, 3], "main"), shaped([1, 2, 3, 4], "grid")]).toEqual([[[1], [2], [3]], [[1, 2, 3]], [[1], [2, 3]], [[1, 3], [2, 4]]]);
});

it("a name with spaces fits as well as one without", () => {
  expect(fuzzyScore("reading list", "Reading list.md")).toBeLessThan(0);
  expect(fuzzyScore("hut list", "Trips/Hut list.md")).toBeLessThan(0);
  expect(fuzzyScore("hut list", "Trips/Hutlist.md")).toBeLessThan(0);
  expect(fuzzyScore("hut list", "Shut the light first.md")).toBeGreaterThanOrEqual(0);
});
