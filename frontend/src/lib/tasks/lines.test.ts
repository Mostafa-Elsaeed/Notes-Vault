import { expect, it } from "vitest";
import { tasksOf, toggleTask } from "./lines";

const note = "- [ ] one\n```\n- [ ] code\n```\n  1. [x] two\n- no task";

it("finds tasks, but not in code", () => {
  expect(tasksOf(note)).toEqual([
    { line: 0, done: false, text: "one", parent: null },
    { line: 4, done: true, text: "two", parent: null },
  ]);
});

it("ticks a task, and opens it again", () => {
  expect(toggleTask(note, 0)).toBe(note.replace("[ ] one", "[x] one"));
  expect(toggleTask(note, 1)).toBe(note.replace("[x] two", "[ ] two"));
  expect(toggleTask(note, 2)).toBeNull();
});
