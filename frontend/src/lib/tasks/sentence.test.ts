import { describe, expect, it } from "vitest";
import { type Quick, parseQuick } from "./quick";
import { noteSentence, notUnderstood, sentenceOf } from "./sentence";

const now = new Date(2026, 11, 31, 10, 0);
const read = (text: string): Quick => parseQuick(text, now);
const say = (text: string, more = {}) => sentenceOf({ ...read(text), ...more }, now).replace(/\u202f/g, " ");

describe("what a task will be, in plain words", () => {
  it("says the day, the time, the rule and the reminder", () => {
    expect(say("Call Omar @tomorrow @7pm *monthly ^10m !high ~Home #work")).toBe(
      "“Call Omar” tomorrow at 7:00 PM, then every month. Reminds you 10 minutes before: tomorrow at 6:50 PM. High priority. In the list “Home”, with #work.",
    );
  });
  it("writes a far day out, with its year", () => {
    expect(say("Pay @30/1/2027")).toBe("“Pay” on Saturday, January 30, 2027. No reminder.");
  });
  it("says that a reminder has already passed", () => {
    expect(say("Call @30/1/2027 @9pm ^1mo")).toMatch(/would be 1 month before: yesterday at 9:00 PM, and that has already passed\.$/);
  });
  it("says it of the first one only, when the task comes back", () => {
    expect(say("Call @30/1/2027 @9pm ^1mo *monthly")).toMatch(/The first reminder would be 1 month before: .* passed\.$/);
  });
  it("says that there is no day", () => {
    expect(say("Read")).toBe("“Read” without a day. No reminder.");
  });
  it("says a habit by its rule first", () => {
    expect(say("Swim @today @11am *2d", { isHabit: true })).toBe("“Swim” every 2 days at 11:00 AM, starting today. Reminds you at its time.");
  });
  it("says when it counts from the day it is done", () => {
    expect(say("Water @today *every 3 days when done")).toContain("then every 3 days, counted from when it is done.");
  });
  it("names a new list", () => {
    expect(say("Paint ~Attic", { isNewList: true })).toContain("In the new list “Attic”.");
  });
});

describe("the note of a task", () => {
  const says = (source: string, isHabit = false) => noteSentence(source, isHabit, now)?.replace(/\u202f/g, " ");
  it("says what its first line means, without its name", () => {
    expect(says("---\ndone: [2026-12-30]\n---\n!Priority:High, %Status:Todo, @Date:01/01/2027, @Time:10:00am, ^Reminder:10m, *Repeat:every day, ~List:Home #home\n\nText\n")).toBe(
      "Tomorrow at 10:00 AM, then every day. Reminds you 10 minutes before: tomorrow at 9:50 AM. High priority. In the list “Home”, with #home.",
    );
  });
  it("says it of a habit, also with the old sign", () => {
    expect(says("@Date:31/12/2026, @Time:6:28pm, @Repeat:every day, ~List:Prayers\n", true)).toBe("Every day at 6:28 PM, starting today. Reminds you at its time. In the routine “Prayers”.");
  });
  it("says when a task was done", () => {
    expect(says("%Status:Done, @Date:30/12/2026, @Done:30/12/2026\n")).toBe("Done yesterday.");
  });
  it("says nothing for other notes", () => {
    expect(says("# Plan\n\nText\n")).toBeUndefined();
  });
});

describe("what was not understood", () => {
  const unread = (text: string, typing: number | null = null) => notUnderstood(text, read(text).marks, typing);
  it("finds symbols that say nothing", () => {
    expect(unread("Call @tomorow ^soon !high")).toEqual(["@tomorow", "^soon"]);
  });
  it("leaves alone what is still written, addresses and words in italics", () => {
    expect(unread("Call @tomo", 5)).toEqual([]);
    expect(unread("Write to a@example.test *really* soon")).toEqual([]);
  });
});
