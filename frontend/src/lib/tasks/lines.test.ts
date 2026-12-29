import { expect, it } from "vitest";
import { changeLine, tasksOf, toggleTask } from "./lines";

const note = "- [ ] one\n```\n- [ ] code\n```\n  1. [x] two\n- no task";

it("finds tasks, but not in code", () => {
  expect(tasksOf(note)).toEqual([
    { line: 0, status: "todo", text: "one", parent: null },
    { line: 4, status: "done", text: "two", parent: null },
  ]);
});

it("ticks a task, and opens it again", () => {
  expect(toggleTask(note, 0)).toBe(note.replace("[ ] one", "[x] one"));
  expect(toggleTask(note, 1)).toBe(note.replace("[x] two", "[ ] two"));
  expect(toggleTask(note, 2)).toBeNull();
});

it("knows a task that was begun, but not a link", () => {
  expect(tasksOf("- [/] one\n- [/](a.md) two").map((t) => [t.status, t.text])).toEqual([["doing", "one"]]);
  expect(toggleTask("- [/] one", 0)).toBe("- [x] one");
  expect(changeLine("- [ ] one", 0, (t) => ({ ...t, status: "doing" }))).toBe("- [/] one");
});
