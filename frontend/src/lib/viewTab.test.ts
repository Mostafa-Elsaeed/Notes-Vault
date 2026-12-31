import { expect, it } from "vitest";
import { TASKS_TAB, viewFeature, viewOfTool, viewsNow, viewTitle } from "./viewTab";

it("knows the pages that are not files", () => {
  expect([viewTitle(TASKS_TAB), viewTitle("Tasks.md"), viewTitle(null)]).toEqual(["Tasks", null, null]);
  expect([viewOfTool("tasks"), viewOfTool("note")]).toEqual([TASKS_TAB, null]);
});

it("knows the feature of a page, for its icon", () => {
  expect([viewFeature(TASKS_TAB), viewFeature("Tasks.md")]).toEqual(["tasks", undefined]);
});

it("leaves out what is turned off", () => {
  expect(viewsNow({ habits: false }).map((v) => v.title)).toEqual(["Tasks", "Templates"]);
});
