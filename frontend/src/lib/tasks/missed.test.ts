import { describe, expect, it } from "vitest";
import { parseTask } from "./format";
import { missedDays, missedIn, withPutAway } from "./missed";
import type { TaskItem } from "./vault";

/** A Thursday, at noon. */
const now = new Date(2026, 11, 31, 12, 0);
const task = (text: string, more: Partial<TaskItem> = {}) =>
  ({ path: `Tasks/Inbox/${parseTask(text).body}.md`, index: -1, title: parseTask(text).body, list: "Inbox", done: false, tags: [], task: parseTask(text), ...more }) as TaskItem;
const habit = (repeat: string, due: string, time: string | null = null) =>
  task("Read", { path: "Habits/Inbox/Read.md", list: ":Inbox", task: { ...parseTask("Read"), repeat, due, time } });
const find = (items: TaskItem[], done: string[] = [], putAway: string[] = [], timeOn?: () => string) =>
  missedIn(items, { now, daysOf: () => ({ done: new Set(done.map((d) => `2026-12-${d}`)) }), putAway, timeOn });
const daysOf = (repeat: string, done: string[], due = "2027-01-01") => missedDays(habit(repeat, due), new Set(done.map((d) => `2026-12-${d}`)), now).map((d) => d.slice(8));

describe("tasks", () => {
  const all = [
    task("Old 📅 2026-12-29"),
    task("Morning 📅 2026-12-31 ⏰ 09:00"),
    task("Evening 📅 2026-12-31 ⏰ 20:00"),
    task("Today 📅 2026-12-31"),
    task("None"),
    task("Done 📅 2026-12-29", { done: true }),
  ];
  it("are missed when their day or time has passed, the newest first", () => {
    expect(find(all).map((m) => [m.kind, m.item.title])).toEqual([["task", "Morning"], ["task", "Old"]]);
  });
  it("stay away when they were put away, until they are for another time", () => {
    const [morning, old] = find(all);
    expect(find(all, [], morning.keys).map((m) => m.item.title)).toEqual(["Old"]);
    expect(find([task("Old 📅 2026-12-30")], [], old.keys)).toHaveLength(1);
    expect(withPutAway([...old.keys, "t|gone||2026-01-01"], morning.keys, find(all))).toEqual([...old.keys, ...morning.keys]);
  });
  it("say that a reminder has come before them", () => {
    const early = { ...task("Trip 📅 2027-01-01 ⏰ 10:00"), task: { ...parseTask("Trip 📅 2027-01-01 ⏰ 10:00"), remind: "1d" } } as TaskItem;
    expect(find([early]).map((m) => [m.kind, m.days])).toEqual([["reminder", ["2027-01-01"]]]);
    expect(find([{ ...early, task: { ...early.task, remind: "10m" } }])).toEqual([]);
  });
});

describe("habits", () => {
  it("are missed on the days that they were for", () => {
    expect(daysOf("every day", ["20", "27", "28", "30"])).toEqual(["24", "25", "26", "29", "31"]);
    expect(daysOf("every monday, thursday", ["21", "24"])).toEqual(["28", "31"]);
    expect(daysOf("every 3 days", ["24", "27"])).toEqual(["30"]);
    expect(daysOf("every week", ["21"])).toEqual([]);
    expect(daysOf("every 30 minutes", ["29"])).toEqual(["30", "31"]);
  });
  it("that were never done count from their first day", () => {
    expect(daysOf("every day", [])).toEqual([]);
    expect(daysOf("every day", [], "2026-12-29")).toEqual(["29", "30", "31"]);
  });
  it("are one line with all days, and today only when its time has passed", () => {
    expect(find([habit("every day", "2026-12-31")], ["28"]).map((m) => m.days)).toEqual([["2026-12-30", "2026-12-29"]]);
    expect(find([habit("every day", "2026-12-31", "08:00")], ["30"]).map((m) => m.days)).toEqual([["2026-12-31"]]);
    expect(find([habit("every day", "2026-12-31", "20:00")], ["30"])).toEqual([]);
    expect(find([habit("every day", "2026-12-31", "20:00")], ["30"], [], () => "11:00")).toHaveLength(1);
  });
  it("can be put away for each day", () => {
    const items = [habit("every day", "2026-12-31")];
    const [{ keys }] = find(items, ["28"]);
    expect(find(items, ["28"], [keys[0]])[0].days).toEqual(["2026-12-29"]);
    expect(find(items, ["28"], keys)).toEqual([]);
  });
});
