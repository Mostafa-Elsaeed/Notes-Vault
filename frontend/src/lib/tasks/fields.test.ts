import { expect, it } from "vitest";
import { fieldsIn, shownValue, takeFields, writeFields } from "./fields";

const ALL = "!Priority:High, %Status:Todo, @Date:30/12/2027, @Time:12:00pm, ^Reminder:1h30m, ~List:Home";
const valuesOf = (text: string) => fieldsIn(text).map((f) => [f.kind, f.value]);

it("reads each field, with or without spaces between them", () => {
  const all = [["priority", "high"], ["status", "todo"], ["day", "2027-12-30"], ["time", "12:00"], ["remind", "1h30m"], ["list", "Home"]];
  expect(valuesOf(ALL)).toEqual(all);
  expect(valuesOf(ALL.replaceAll(", ", ","))).toEqual(all);
  expect(valuesOf('!priority:low %status:to do @day:2027-01-05 @time:18:30 @Repeat:every monday and friday ~list:"New house"')).toEqual([
    ["priority", "low"], ["status", "todo"], ["day", "2027-01-05"], ["time", "18:30"], ["repeat", "every week on Monday, Friday"], ["list", "New house"],
  ]);
});

it("writes them as they are read", () => {
  const values = { list: "🏠 Home", repeat: "every week on Monday, Friday", status: "done", done: "2026-12-29", priority: "medium", day: "2027-01-05", time: "00:05", remind: "0m" };
  const text = writeFields(values);
  expect(text).toBe('!Priority:Medium, %Status:Done, @Date:05/01/2027, @Time:12:05am, ^Reminder:0m, *Repeat:every week on Monday, Friday, @Done:29/12/2026, ~List:"🏠 Home"');
  expect(Object.fromEntries(valuesOf(text))).toEqual(values);
  expect(writeFields({ priority: "high", status: "todo", day: "2027-12-30", time: "12:00", remind: "1h30m", list: "Home" })).toBe(ALL);
});

it("leaves other text alone", () => {
  for (const text of ["!Priority:Blue", "@Date:31/02/2027", "@Time:25:00", "a@Date:30/12/2027", "^Reminder:soon", "Priority:High", "%Status:", "mail@Time:5pm"]) expect(fieldsIn(text), text).toEqual([]);
  expect(takeFields("Call mom !Priority:High, @Date:30/12/2027 #a", ["priority", "day"])).toEqual({ values: { priority: "high", day: "2027-12-30" }, rest: expect.stringMatching(/^Call mom\s+#a$/) });
});

it("is shown in words, whatever is written", () => {
  const shown = (text: string) => fieldsIn(text).map((f) => `${f.name} ${shownValue(f)}`);
  expect(shown("@Repeat:1d")).toEqual(["Repeat Every day"]);
  expect(shown("@Repeat:every week on Monday")).toEqual(["Repeat Every week on Monday"]);
  expect(shown("@Repeat:1h30m")).toEqual(["Repeat Every 1 hour 30 minutes"]);
  expect(shown("^Reminder:1h10m, ^Every:15m")).toEqual(["Reminder 1 hour 10 minutes before", "Every 15 minutes"]);
  expect(shown("^Reminder:0m")).toEqual(["Reminder At its time"]);
  expect(shown("^Every:1h")).toEqual(["Every hour"]);
});
