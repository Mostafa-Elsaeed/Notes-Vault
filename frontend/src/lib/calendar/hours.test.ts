import { expect, it } from "vitest";
import { isoDay } from "@/lib/days";
import { besideEachOther, daysOf, partOfEvent, partOfTime, stepBy } from "./hours";

const thursday = new Date(2026, 11, 31);
const at = (day: string, time: string) => new Date(`${day}T${time}`).toISOString();

it("has the days of a week from the first day of the country, also into the next year", () => {
  expect(daysOf(thursday, "week", 1).map(isoDay)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  expect(daysOf(thursday, "week", 6).map(isoDay)[0]).toBe("2026-12-26");
  expect(daysOf(thursday, "day", 1)).toEqual([thursday]);
});

it("goes on by a month, a week or a day", () => {
  expect([stepBy(thursday, "month", 2), stepBy(thursday, "week", 1), stepBy(thursday, "day", -1)].map(isoDay)).toEqual(["2027-02-28", "2027-01-07", "2026-12-30"]);
});

it("gives a time without an end half an hour, which stays on the day", () => {
  expect(partOfTime("18:30")).toEqual({ from: 1110, to: 1140 });
  expect(partOfTime("23:50")).toEqual({ from: 1410, to: 1440 });
});

it("cuts an event at midnight", () => {
  const night = { start: at("2026-12-30", "22:00"), end: at("2027-01-01", "01:15"), allDay: false };
  expect(["2026-12-30", "2026-12-31", "2027-01-01"].map((day) => partOfEvent(night, day))).toEqual([{ from: 1320, to: 1440 }, null, { from: 0, to: 75 }]);
  expect(partOfEvent({ start: "2026-12-30", end: "2026-12-31", allDay: true }, "2026-12-30")).toBeNull();
  expect(partOfEvent({ start: at("2026-12-30", "09:00"), end: at("2026-12-30", "09:05"), allDay: false }, "2026-12-30")).toEqual({ from: 540, to: 570 });
});

it("puts what is at the same time beside each other, and nothing else", () => {
  const part = (id: string, from: number, to: number) => ({ id, from, to });
  const all = besideEachOther([part("d", 200, 230), part("a", 0, 100), part("b", 50, 80), part("c", 80, 120), part("e", 120, 150)]);
  expect(all.map(({ id, lane, of }) => [id, lane, of])).toEqual([["a", 0, 2], ["b", 1, 2], ["c", 1, 2], ["e", 0, 1], ["d", 0, 1]]);
});
