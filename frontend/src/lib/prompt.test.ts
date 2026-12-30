import { expect, it } from "vitest";
import { hasSymbol, isFinished, matchesWords, readPrompt, sumOf } from "./prompt";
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
