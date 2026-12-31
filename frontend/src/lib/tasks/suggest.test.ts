import { describe, expect, it } from "vitest";
import { parseQuick } from "./quick";
import { suggest, symbolAt } from "./suggest";

// A Monday, in the middle of the day.
const now = new Date(2026, 11, 28, 12, 0);
const lists = ["Inbox", "Home", "New house"];
const tags = ["work", "homework", "area/home"];
function at(text: string) {
  const typed = symbolAt(text, text.length);
  return typed ? suggest(typed, { quick: parseQuick(text, now), lists, tags, now }) : null;
}
const titles = (text: string) => at(text)?.map((s) => s.title);

describe("the symbol at the cursor", () => {
  it("starts a word, and is the last one", () => {
    expect(symbolAt("Call @tom", 9)).toEqual({ symbol: "@", from: 5, query: "tom" });
    expect(symbolAt("a @today !hi", 12)).toEqual({ symbol: "!", from: 9, query: "hi" });
    expect(symbolAt("a @today !hi", 5)).toEqual({ symbol: "@", from: 2, query: "to" });
    for (const text of ["mail a@b", "meet @ home", "plain", "Wow!"]) expect(symbolAt(text, text.length), text).toBeNull();
  });
});

describe("suggestions", () => {
  it("have days and times after an @", () => {
    expect(titles("a @")).toEqual(["Today", "Tomorrow", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Next week", "Next month", "9:00 AM", "12:00 PM", "3:00 PM", "6:00 PM", "9:00 PM"]);
    expect(at("a @tom")).toEqual([{ kind: "day", title: "Tomorrow", note: undefined, insert: "@tomorrow" }]);
    expect(titles("a @next f")).toEqual(["Next friday"]);
    expect(titles("a @5")).toEqual(["5:00 AM", "5:00 PM", "In 5 days"]);
    expect(titles("a @in 2 w")).toEqual(["In 2 weeks"]);
  });

  it("do not offer a second day", () => {
    expect(titles("a tomorrow @")).toEqual(["9:00 AM", "12:00 PM", "3:00 PM", "6:00 PM", "9:00 PM"]);
    expect(titles("a 5pm @t")).toEqual(["Today", "Tomorrow", "Thursday", "Tuesday", "Next tuesday", "Next thursday"]);
  });

  it("have only times, from the next hour on, when a time is asked for", () => {
    const times = (text: string, at = now) => suggest(symbolAt(text, text.length)!, { quick: parseQuick(text, at), lists, tags, only: "time", now: at }).map((s) => s.title);
    expect(times("a today @").slice(0, 2)).toEqual(["1:00 PM", "2:00 PM"]);
    expect(times("a tomorrow @")).toHaveLength(16);
    expect(times("a today @", new Date(2026, 11, 28, 23, 30))[0]).toBe("7:00 AM");
    expect(times("a today @6")).toEqual(["6:00 AM", "6:00 PM"]);
  });

  it("have reminders after a ^", () => {
    expect(titles("a 5pm ^")).toEqual(["At its time", "5 minutes before", "10 minutes before", "15 minutes before", "20 minutes before", "30 minutes before", "1 hour before", "2 hours before", "1 day before", "2 days before", "1 week before", "1 month before", "Every 15 minutes until done", "Every 30 minutes until done", "Every hour until done"]);
    expect(titles("a today ^")?.[0]).toBe("On the day");
    expect(titles("a ^15")).toEqual(["15 minutes before", "15 hours before", "15 days before", "15 weeks before", "1 year 3 months before", "15 years before"]);
    expect(titles("a ^10m")).toEqual([]);
    expect(at("a 5pm ^1h10")).toEqual([{ kind: "remind", title: "1 hour 10 minutes before", note: "^1h10m", insert: "^1h10m" }]);
  });

  it("have priorities, lists and tags", () => {
    expect(titles("a !")).toEqual(["High", "Medium", "Low"]);
    expect(at("a ~new h")).toEqual([{ kind: "list", title: "New house", insert: '~"New house"' }]);
    expect(titles("a #home")).toEqual(["homework", "area/home"]);
  });

  it("end when the word is complete", () => {
    for (const text of ["a !high", "a @today", "a @today and", "a ~Home", "a ~home now", "a #work"]) expect(at(text), text).toEqual([]);
  });

  it("are understood when they are chosen", () => {
    for (const text of ["a @", "a @5", "a @in", "a @next", "a ^", "a !", "a ~"]) for (const s of at(text)!) expect(parseQuick(`a ${s.insert}`, now).title, s.insert).toBe("a");
  });
});
