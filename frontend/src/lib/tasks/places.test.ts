import { describe, expect, it } from "vitest";
import { parseTask, plain, tagsOf } from "./format";
import { ALL, DONE, doneGroups, emojiOf, follow, groupsAt, placesOf, presetOf, tasksAt, TODAY, WEEK } from "./places";
import type { TaskItem } from "./vault";

// A Tuesday.
const now = new Date(2026, 11, 29, 12);
function item(text: string, index: number, more: Partial<TaskItem> = {}): TaskItem {
  const task = parseTask(text);
  return { path: "Tasks/Work.md", index, parent: null, status: "todo", done: false, text, task, title: plain(task.body), tags: tagsOf(task.body), list: "Work", ...more };
}
const done = { status: "done", done: true } as const;
const items = [
  item("late 📅 2026-12-20", 0),
  item("part", 1, { parent: 0 }),
  item("today #home 📅 2026-12-29", 2),
  item("friday 📅 2027-01-01", 3),
  item("in a week 📅 2027-01-05", 4),
  item("some day #area/home", 5),
  item("was done ✅ 2026-12-29", 6, done),
  item("done long ago ✅ 2026-12-01", 7, done),
  item("elsewhere", 0, { path: "Plan.md", list: null }),
];
const at = (place: string) => tasksAt(items, place, now).map((i) => i.title.split(" ")[0]);

describe("places", () => {
  it("have the tasks that belong there, with their parts", () => {
    expect(at(TODAY)).toEqual(["late", "part", "today", "was"]);
    expect(at(WEEK)).toEqual(["late", "part", "today", "friday"]);
    expect(at(DONE)).toEqual(["was", "done"]);
    expect(at("work")).toHaveLength(8);
    expect(at(ALL)).toHaveLength(9);
    expect(at("#area")).toEqual(["some"]);
  });

  it("know how many are open", () => {
    const { days, lists, tags } = placesOf(items, ["Inbox", "Work"], now);
    expect(days.map((p) => p.open)).toEqual([7, 2, 3]);
    expect(lists.map((p) => [p.name, p.open])).toEqual([["Inbox", 0], ["Work", 6]]);
    expect(tags.map((p) => p.name)).toEqual(["#area/home", "#home"]);
  });

  it("give a new task what it needs to be seen there", () => {
    expect([TODAY, "Work", "#home", ALL].map((p) => presetOf(p, now))).toEqual([{ day: "2026-12-29" }, { list: "Work" }, { tag: "home" }, {}]);
  });

  it("have headings", () => {
    const titles = (place: string) => groupsAt(tasksAt(items, place, now), place, now).map((g) => g.title);
    expect(titles(ALL)).toEqual(["Late", "Today", "Upcoming", "No day", "Done"]);
    expect(titles(WEEK).slice(0, 2)).toEqual(["Late", "Today"]);
    expect(titles(WEEK)).toHaveLength(3);
  });

  it("list what was done by day, with tasks that repeat on each of theirs", () => {
    const water = item("water 🔁 every day", 8);
    const groups = doneGroups(tasksAt(items, DONE, now), [water], () => ["2026-10-01", "2026-12-28", "2026-12-29"], now);
    expect(groups.map((g) => [g.title, g.items.length, g.again?.length])).toEqual([["Today", 1, 1], ["Yesterday", 0, 1], ["Tue, Dec 1", 1, 0]]);
  });
});

it("takes the icon of a list from its name", () => {
  expect(emojiOf("🏠 Memo")).toEqual({ emoji: "🏠", name: "Memo" });
  expect(emojiOf("👩‍💻 Work")).toEqual({ emoji: "👩‍💻", name: "Work" });
  expect(emojiOf("🇬🇧Trip")).toEqual({ emoji: "🇬🇧", name: "Trip" });
  for (const name of ["Work", "2027", "🏠"]) expect(emojiOf(name)).toEqual({ name });
});

it("finds a task again after a change", () => {
  const [a, b] = [item("a", 0), item("b", 1)];
  expect(follow([item("new", 0), item("a", 1), item("b", 2)], b)?.index).toBe(2);
  expect(follow([a, item("b, changed", 1)], b)?.text).toBe("b, changed");
  expect(follow([a], b)).toBeNull();
});
