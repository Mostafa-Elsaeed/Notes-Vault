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
    expect(titles("a @")).toEqual(["Today", "Tomorrow", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Next week", "Next month", "09:00", "12:00", "15:00", "18:00", "21:00"]);
    expect(at("a @tom")).toEqual([{ kind: "day", title: "Tomorrow", note: undefined, insert: "@tomorrow" }]);
    expect(titles("a @next f")).toEqual(["Next friday"]);
    expect(titles("a @5")).toEqual(["05:00", "17:00", "In 5 days"]);
    expect(titles("a @in 2 w")).toEqual(["In 2 weeks"]);
  });

  it("do not offer a second day", () => {
    expect(titles("a tomorrow @")).toEqual(["09:00", "12:00", "15:00", "18:00", "21:00"]);
    expect(titles("a 5pm @t")).toEqual(["Today", "Tomorrow", "Thursday", "Tuesday", "Next tuesday", "Next thursday"]);
  });

  it("have reminders after a ^", () => {
    expect(titles("a 5pm ^")).toEqual(["At its time", "5 minutes before", "10 minutes before", "30 minutes before", "1 hour before", "2 hours before", "1 day before", "2 days before"]);
    expect(titles("a today ^")?.[0]).toBe("On the day");
    expect(titles("a ^15")).toEqual(["15 minutes before", "15 hours before", "15 days before"]);
    expect(titles("a ^10m")).toEqual([]);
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
