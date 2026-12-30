import { describe, expect, it } from "vitest";
import { parseTask } from "./format";
import { readChoices, USUAL_CHOICES } from "./reminderChoices";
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

describe("what was chosen", () => {
  const now = new Date(2026, 11, 29, 21);
  const habit = (text: string) => ({ ...item(text), path: "h.md", index: -1, list: ":Inbox" }) as TaskItem;
  const { sleep } = USUAL_CHOICES;
  const timesOf = (one: TaskItem, choices = USUAL_CHOICES) =>
    remindersOf([one], now, choices).map((r) => new Date(r.at)).filter((d) => d < new Date(2026, 11, 30, 11)).map((d) => `${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
  it("leaves out tasks or habits", () => {
    const both = [item("t ⏰ 23:00 📅 2026-12-29"), habit("h 🔁 every day ⏰ 21:30 📅 2026-12-29")];
    const titles = (choices: object) => [...new Set(remindersOf(both, now, { ...USUAL_CHOICES, ...choices }).map((r) => r.title))];
    expect(titles({})).toEqual(["h", "t"]);
    expect(titles({ habits: false })).toEqual(["t"]);
    expect(titles({ tasks: false })).toEqual(["h"]);
  });
  it("lets the habits of a night wait until the morning", () => {
    const water = habit("w 🔁 every 2 hours ⏰ 21:30 📅 2026-12-29");
    expect(timesOf(water)).toEqual(["29 21:30", "30 07:00", "30 07:30", "30 09:30"]);
    expect(timesOf(water, { ...USUAL_CHOICES, sleep: { ...sleep, on: false } })).toContain("30 03:30");
    expect(timesOf(water, { ...USUAL_CHOICES, sleep: { on: true, from: "01:00", to: "09:00" } })).toEqual(["29 21:30", "29 23:30", "30 09:00", "30 09:30"]);
  });
  it("leaves out what comes again anyway", () => {
    expect(timesOf(habit("s 🔁 every day ⏰ 21:30 🔔 every 1h 📅 2026-12-29"), { ...USUAL_CHOICES, sleep: { ...sleep, from: "23:00" } })).toEqual(["29 21:30", "29 22:30"]);
  });
  it("keeps a time that was chosen for a habit, and tasks", () => {
    expect(timesOf(habit("p 🔁 every day ⏰ 05:00 📅 2026-12-30"))).toEqual(["30 05:00"]);
    expect(timesOf(item("t ⏰ 05:00 📅 2026-12-30"))).toEqual(["30 05:00"]);
  });
  it("is read from the settings of the vault", () => {
    expect(readChoices("{}")).toEqual(USUAL_CHOICES);
    expect(readChoices('{"reminders":{"habits":false,"sleep":{"from":"23:15","to":"x"}}}')).toEqual({ tasks: true, habits: false, sleep: { on: true, from: "23:15", to: "07:00" } });
  });
});
