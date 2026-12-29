import { describe, expect, it } from "vitest";
import { parseTask } from "./format";
import { changeHabitDay, habitDays, habitLabel, lastWeeks, newHabit, repeatOn } from "./habits";
import { remindersOf } from "./reminders";
import type { TaskItem } from "./vault";

/** A Tuesday. */
const now = new Date(2026, 11, 29, 12, 0);
const days = (repeat: string, done: string[]) => {
  const { streak, best } = habitDays(`---\ndone: [${done.map((d) => `2026-12-${d}`).join(", ")}]\n---\n`, repeat, now);
  return [streak, best];
};

describe("a streak", () => {
  it("counts days in a row, and is not over while today can still be done", () => {
    expect(days("every day", ["27", "28", "29"])).toEqual([3, 3]);
    expect(days("every day", ["26", "27", "28"])).toEqual([3, 3]);
    expect(days("every day", ["20", "21", "22", "23", "27"])).toEqual([0, 4]);
    expect(days("every day", [])).toEqual([0, 0]);
  });
  it("leaves out days that it is not for", () => {
    expect(days("every weekday", ["24", "25", "28"])).toEqual([3, 3]);
    expect(days("every week on Monday, Thursday", ["21", "24", "28"])).toEqual([3, 3]);
    expect(days("every week on Monday, Thursday", ["21", "28"])).toEqual([1, 1]);
    expect(days("every 3 days", ["22", "25", "27"])).toEqual([3, 3]);
  });
  it("counts once a week on any day", () => {
    expect(days("every week", ["07", "20", "21"])).toEqual([3, 3]);
    expect(days("every week", ["01", "13"])).toEqual([0, 2]);
  });
});

describe("a day of a habit", () => {
  const note = (date: string, done: string) => `---\ndone: [${done}]\n---\n%Status:Todo, @Date:${date}/12/2026, @Repeat:every day, ~List:Habits\n\n- [x] shoes\n`;
  const change = (source: string, day: string, isDone: boolean) => changeHabitDay(source, { name: "Run", now, list: "Habits" }, `2026-12-${day}`, isDone, now);
  it("is done, and is not done again", () => {
    const done = change(note("29", "2026-12-28"), "29", true)!;
    expect(done).toBe(note("30", "2026-12-28, 2026-12-29").replace("[x]", "[ ]"));
    expect(change(done, "29", false)).toBe(note("29", "2026-12-28").replace("[x]", "[ ]"));
  });
  it("can be added later, and does not move what is for today", () => {
    expect(change(note("27", "2026-12-26"), "27", true)).toBe(note("29", "2026-12-26, 2026-12-27"));
    expect(change(note("30", "2026-12-29"), "27", true)).toBe(note("30", "2026-12-27, 2026-12-29"));
  });
  it("is none without a rule", () => {
    expect(change("%Status:Todo", "29", true)).toBeNull();
    expect(change("Text", "29", true)).toBeNull();
  });
});

it("makes a habit of what was written, or of what was chosen", () => {
  expect(newHabit("Drink water", [0, 1, 2, 3, 4, 5, 6], "08:00", now)).toMatchObject({ body: "Drink water", repeat: "every day", due: "2026-12-29", time: "08:00" });
  expect(newHabit("Run every monday at 7am", [2], null, now)).toMatchObject({ body: "Run", repeat: "every week on Monday", due: "2027-01-04", time: "07:00" });
  expect(newHabit("Read", [4, 1], null, now)?.repeat).toBe("every week on Monday, Thursday");
  expect([newHabit(" ", [1], null, now), newHabit("Read", [], null, now)]).toEqual([null, null]);
  expect([repeatOn([]), repeatOn([1, 2, 3, 4, 5]), repeatOn([0, 6])]).toEqual([null, "every weekday", "every week on Saturday, Sunday"]);
});

it("says shortly when it is", () => {
  expect(["every week on Monday, Thursday", "every 2 weeks on Monday", "every day"].map(habitLabel)).toEqual(["Mon, Thu", "Every 2 weeks on Monday", "Every day"]);
});

it("shows whole weeks until this one", () => {
  const shown = lastWeeks(2, 1, now);
  expect([shown.length, shown[0], shown[13]]).toEqual([14, new Date(2026, 11, 21), new Date(2027, 0, 3)]);
});

it("reminds of a habit on its next days, too, also of one that was missed", () => {
  const item = (text: string, list: string) => ({ done: false, task: parseTask(text), title: "Run", path: "a.md", index: -1, list }) as TaskItem;
  const at = (text: string, list = "Habits") => remindersOf([item(text, list)], now).map((r) => new Date(r.at).getDate());
  expect(at("Run @Date:20/12/2026, @Time:5:00pm, @Repeat:every day").slice(0, 3)).toEqual([29, 30, 31]);
  expect(at("Run @Date:29/12/2026, @Time:5:00pm, @Repeat:every week")).toEqual([29, 5, 12]);
  expect(at("Run @Date:29/12/2026, @Time:5:00pm, @Repeat:every week", "Home")).toEqual([29]);
});
