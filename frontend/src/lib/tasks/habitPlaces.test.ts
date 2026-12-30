import { expect, it } from "vitest";
import { parseTask } from "./format";
import { areasOf, byTime, isAt, levelOf, routineOf, scoreOf } from "./habitPlaces";
import type { TaskItem } from "./vault";

const habit = (title: string, time: string | null, tags: string[] = [], repeat = "every day") => ({ title, tags, task: { ...parseTask(title), time, repeat } }) as TaskItem;

it("puts a habit into the part of the day it is for", () => {
  expect(["06:30", "11:59", "12:00", "17:00", null].map((time) => routineOf(time, "every day"))).toEqual(["morning", "morning", "afternoon", "evening", "any"]);
  expect(routineOf("08:00", "45m")).toBe("any");
});

it("finds habits by routine and area, in the order of the day", () => {
  const all = [habit("Read", null, ["Learning"]), habit("Tidy", "18:00"), habit("Run", "06:30", ["health", "learning"])];
  expect([...all].sort(byTime).map((h) => h.title)).toEqual(["Run", "Tidy", "Read"]);
  expect(areasOf(all)).toEqual(["health", "Learning"]);
  const at = (place: string) => all.filter((h) => isAt(h, place)).map((h) => h.title);
  expect([at("all"), at("morning"), at("any"), at("#learning")]).toEqual([["Read", "Tidy", "Run"], ["Run"], ["Read"], ["Read", "Run"]]);
});

it("counts what was done of what there was to do", () => {
  const of = (repeat: string, ...done: string[]) => ({ repeat, days: { done: new Set(done.map((d) => `2026-12-${d}`)) } });
  const habits = [of("every day", "20", "28", "29"), of("every day", "27"), of("every monday", "21"), of("every week", "21"), of("every day")];
  const on = (day: number) => scoreOf(habits, new Date(2026, 11, day));
  expect(on(19)).toEqual({ done: 0, of: 0 });
  // A Monday: the first is done, the second and the one for Mondays are not, and "every week" has time until Sunday.
  expect(on(28)).toEqual({ done: 1, of: 3 });
  expect(on(20)).toEqual({ done: 1, of: 1 });
  expect([on(19), on(28), { done: 1, of: 2 }, on(20)].map(levelOf)).toEqual([0, 1, 2, 3]);
});
