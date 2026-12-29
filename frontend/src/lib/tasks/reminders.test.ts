import { describe, expect, it } from "vitest";
import { parseTask } from "./format";
import { reminderTime, remindersOf } from "./reminders";
import type { TaskItem } from "./vault";

const at = (text: string) => reminderTime(parseTask(text));
const item = (text: string, done = false) => ({ done, task: parseTask(text), title: text[0], path: "a.md" }) as TaskItem;

describe("the time of a reminder", () => {
  it("is the time of the task, or before it", () => {
    expect(at("a ⏰ 17:00 📅 2026-12-29")).toEqual(new Date(2026, 11, 29, 17));
    expect(at("a ⏰ 17:00 🔔 10m 📅 2026-12-29")).toEqual(new Date(2026, 11, 29, 16, 50));
    expect(at("a ⏰ 17:00 🔔 1h10m 📅 2026-12-29")).toEqual(new Date(2026, 11, 29, 15, 50));
    expect(at("a ⏰ 17:00 🔔 1mo2d3h20m 📅 2027-03-31")).toEqual(new Date(2027, 1, 26, 13, 40));
    expect(at("a ⏰ 00:30 🔔 1h 📅 2027-01-01")).toEqual(new Date(2026, 11, 31, 23, 30));
  });
  it("is in the morning for a task without a time, when one is wanted", () => {
    expect(at("a 📅 2026-12-29")).toBeNull();
    expect(at("a 🔔 0m 📅 2026-12-29")).toEqual(new Date(2026, 11, 29, 9));
    expect(at("a 🔔 1d 📅 2026-12-29")).toEqual(new Date(2026, 11, 28, 9));
    expect(at("a 🔔 1d")).toBeNull();
  });
});

it("lists what is open and still to come", () => {
  const items = [item("c ⏰ 17:00 📅 2026-12-30"), item("b ⏰ 09:59 📅 2026-12-29"), item("old ⏰ 09:00 📅 2026-12-28"), item("done ⏰ 17:00 📅 2026-12-30", true), item("no 📅 2026-12-30")];
  expect(remindersOf(items, new Date(2026, 11, 29, 10)).map((r) => r.title)).toEqual(["b", "c"]);
});
