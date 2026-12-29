import { expect, it } from "vitest";
import { vaultOf } from "@/lib/tasks/testVault";
import { allTasks } from "@/lib/tasks/vault";
import { findTask, focusTaskOf, writeWork } from "./work";

const now = new Date(2026, 11, 29, 12, 0);
const work = async (notes: Record<string, string>, title: string, minutes: number, isDone = false) => {
  const where = vaultOf(notes);
  await writeWork(where, allTasks(where.vault).find((i) => i.title === title)!, { minutes, isDone }, now);
  return notes;
};

it("adds the time to the note of a task", async () => {
  const path = "Tasks/Home/Paint.md";
  const notes = { [path]: "%Status:Todo, ~List:Home\n\nBlue\n" };
  await work(notes, "Paint", 25);
  await work(notes, "Paint", 50);
  expect(notes[path]).toBe("%Status:Todo, @Spent:1h15m, ~List:Home\n\nBlue\n");
  await work(notes, "Paint", 5, true);
  expect(notes[path]).toBe("%Status:Done, @Done:29/12/2026, @Spent:1h20m, ~List:Home\n\nBlue\n");
});

it("adds the time to a line in any note, and ticks it", async () => {
  const notes = { "Plan.md": "# Plan\n- [ ] Paint\n- [ ] Clean\n" };
  await work(notes, "Clean", 25);
  expect(notes["Plan.md"]).toBe("# Plan\n- [ ] Paint\n- [ ] Clean @Spent:25m\n");
  await work(notes, "Clean", 0, true);
  expect(notes["Plan.md"]).toBe("# Plan\n- [ ] Paint\n- [x] Clean @Done:29/12/2026, @Spent:25m\n");
});

it("does not move a habit on once more when it was done today already", async () => {
  const path = "Tasks/Habits/Read.md";
  const notes = { [path]: "---\ndone: [2026-12-29]\n---\n%Status:Todo, @Date:30/12/2026, @Repeat:every day, ~List:Habits\n" };
  await work(notes, "Read", 25, true);
  expect(notes[path]).toBe("---\ndone: [2026-12-29]\n---\n%Status:Todo, @Date:30/12/2026, @Repeat:every day, @Spent:25m, ~List:Habits\n");
});

it("finds the task again after its line or its note was changed", () => {
  const items = (notes: Record<string, string>) => allTasks(vaultOf(notes).vault);
  const was = focusTaskOf(items({ "Plan.md": "- [ ] Paint\n" })[0]);
  expect(findTask(items({ "Plan.md": "- [ ] Clean\n- [ ] Paint !Priority:High\n" }), was)).toMatchObject({ index: 1 });
  expect(findTask(items({ "Plan.md": "", "Tasks/Home/Paint.md": "%Status:Todo\n" }), was)).toMatchObject({ path: "Tasks/Home/Paint.md" });
  expect(findTask(items({ "Plan.md": "- [ ] Clean\n" }), was)).toBeNull();
  expect(findTask(items({ "A.md": "- [ ] Paint\n", "B.md": "- [ ] Paint\n" }), was)).toBeNull();
});
