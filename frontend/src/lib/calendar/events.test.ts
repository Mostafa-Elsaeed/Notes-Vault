import { expect, it } from "vitest";
import { type CalendarEvent, eventsByDay, linkOf, whenOf } from "./events";

const event = (start: string, end: string, rest: Partial<CalendarEvent> = {}): CalendarEvent => ({ calendar: "c", title: "x", start, end, allDay: start.length === 10, place: null, link: null, ...rest });
const [from, to] = [new Date(2026, 11, 1), new Date(2027, 0, 1)];
const daysOf = (...events: CalendarEvent[]) => Object.fromEntries([...eventsByDay(events, from, to)].map(([day, list]) => [day.slice(5), list.map((e) => (e.time ? `${e.event.title} ${e.time.replace(/\s/g, " ")}` : e.event.title))]));

it("puts whole days on each of their days, without the one after", () => {
  expect(daysOf(event("2026-12-24", "2026-12-26"))).toEqual({ "12-24": ["x"], "12-25": ["x"] });
  expect(Object.keys(daysOf(event("2026-10-01", "2026-12-03")))).toEqual(["12-01", "12-02"]);
  expect(Object.keys(daysOf(event("2026-12-30", "2027-03-01")))).toEqual(["12-30", "12-31"]);
});

it("puts times on the days of this device, the whole days first", () => {
  const late = event("2026-12-30T22:00:00", "2026-12-31T02:00:00", { title: "Party" });
  expect(daysOf(late, event("2026-12-30T09:00:00", "2026-12-30T10:00:00", { title: "Class" }), event("2026-12-30", "2026-12-31", { title: "Day" }))).toEqual({ "12-30": ["Day", "Class 9:00 AM", "Party 10:00 PM"], "12-31": ["Party until 2:00 AM"] });
  expect(Object.keys(daysOf(event("2026-12-30T22:00:00", "2026-12-31T00:00:00")))).toEqual(["12-30"]);
  const utc = "2026-12-30T12:00:00Z";
  expect(Object.keys(daysOf(event(utc, utc)))).toHaveLength(1);
  expect(daysOf(event("nonsense!!", "x"))).toEqual({});
});

it("says when it is", () => {
  const plain = (e: CalendarEvent) => whenOf(e).replace(/\s/g, " ");
  expect(plain(event("2026-12-30", "2026-12-31"))).toBe("All day");
  expect(plain(event("2026-12-24", "2026-12-27"))).toBe("Dec 24 – Dec 26");
  expect(plain(event("2026-12-30T09:00:00", "2026-12-30T10:30:00"))).toBe("9:00 AM – 10:30 AM");
  expect(plain(event("2026-12-30T09:00:00", "2026-12-30T09:00:00"))).toBe("9:00 AM");
});

it("leads to its page or its call, and to nothing else", () => {
  expect(linkOf(event("", "", { place: "https://meet.example/x" }))).toBe("https://meet.example/x");
  expect(linkOf(event("", "", { place: "Room 1" }))).toBeNull();
  expect(linkOf(event("", "", { link: "javascript:alert(1)" }))).toBeNull();
});
