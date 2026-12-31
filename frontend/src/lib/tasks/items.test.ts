import { expect, it } from "vitest";
import { taskItems } from "./items";
import { vaultOf } from "./testVault";

const { vault } = vaultOf({
  "Tasks/Home/Clean.md": "%Status:Todo, @Date:31/12/2026, @Repeat:every week, ~List:Home\n",
  "Habits/Inbox/Read.md": "@Date:31/12/2026, @Repeat:every day, ~List:Inbox\n",
  "Trip.md": "- [ ] Pack\n",
});
const titles = (tasksOn: boolean, habitsOn: boolean) => {
  const { tasks, habits, all } = taskItems(vault, null, tasksOn, habitsOn);
  return { tasks: tasks.map((t) => t.title), habits: habits.map((t) => t.title), all: all.map((t) => t.title).sort() };
};

it("keeps habits apart from tasks that repeat", () => {
  expect(titles(true, true)).toEqual({ tasks: ["Clean"], habits: ["Read"], all: ["Clean", "Pack", "Read"] });
});

it("has none of what is turned off, so that it does not remind either", () => {
  expect(titles(true, false)).toEqual({ tasks: ["Clean"], habits: [], all: ["Clean", "Pack"] });
  expect(titles(false, true).all).toEqual(["Read"]);
  expect(titles(false, false).all).toEqual([]);
});
