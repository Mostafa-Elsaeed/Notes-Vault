import { expect, it } from "vitest";
import { changesOf, daysBetween, draftOf, movedBy, movedTo, newDraft, timesOf, withStart } from "./editing";
import type { CalendarEvent } from "./events";

const local = (day: string, time: string) => new Date(`${day}T${time}`).toISOString().replace(".000", "");
const event = (start: string, end: string, rest: Partial<CalendarEvent> = {}): CalendarEvent => ({ calendar: "c", title: "Lunch", start, end, allDay: start.length === 10, place: null, link: null, id: "1", canChange: true, ...rest });
const lunch = event(local("2026-12-30", "12:00"), local("2026-12-30", "13:30"));
const trip = event("2026-12-24", "2026-12-27");

it("begins at the next full hour, also when that ends tomorrow", () => {
  expect(newDraft("2026-12-30", "c", new Date(2026, 11, 30, 9, 20))).toMatchObject({ day: "2026-12-30", time: "10:00", lastDay: "2026-12-30", endTime: "11:00" });
  expect(newDraft("2026-12-30", "c", new Date(2026, 11, 30, 23, 20))).toMatchObject({ time: "23:00", lastDay: "2026-12-31", endTime: "00:00" });
});

it("shows the last day of whole days, and sends the one after", () => {
  expect(draftOf(trip)).toMatchObject({ day: "2026-12-24", lastDay: "2026-12-26" });
  expect(timesOf(draftOf(trip))).toEqual({ start: "2026-12-24", end: "2026-12-27", allDay: true });
  expect(timesOf(draftOf(lunch))).toEqual({ start: lunch.start, end: lunch.end, allDay: false });
});

it("stays as long as it was when its start moves", () => {
  expect(withStart(draftOf(lunch), { time: "23:00" })).toMatchObject({ time: "23:00", lastDay: "2026-12-31", endTime: "00:30" });
  expect(withStart(draftOf(trip), { day: "2026-12-30" })).toMatchObject({ day: "2026-12-30", lastDay: "2027-01-01" });
});

it("goes to another time of a day, as long as it was", () => {
  expect(movedTo(lunch, 1, "23:00")).toEqual({ start: local("2026-12-31", "23:00"), end: local("2027-01-01", "00:30"), allDay: false });
  expect(movedTo(lunch, 1)).toEqual(movedBy(lunch, 1));
  expect(movedTo(trip, 1, "10:00")).toEqual(movedBy(trip, 1));
});

it("cannot end before it starts", () => {
  expect(timesOf({ ...draftOf(lunch), endTime: "11:00" })).toBeNull();
  expect(timesOf({ ...draftOf(trip), lastDay: "2026-12-23" })).toBeNull();
});

it("sends only what was changed", () => {
  const draft = draftOf(lunch);
  expect(changesOf(lunch, draft)).toEqual({});
  expect(changesOf(lunch, { ...draft, title: " Dinner ", place: "Home" })).toEqual({ title: "Dinner", place: "Home" });
  expect(changesOf(lunch, { ...draft, allDay: true })).toEqual({ start: "2026-12-30", end: "2026-12-31", allDay: true });
});

it("moves to another day at the same time", () => {
  expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
  expect(movedBy(lunch, 3)).toEqual({ start: local("2027-01-02", "12:00"), end: local("2027-01-02", "13:30"), allDay: false });
  expect(movedBy(trip, -1)).toEqual({ start: "2026-12-23", end: "2026-12-26", allDay: true });
});
