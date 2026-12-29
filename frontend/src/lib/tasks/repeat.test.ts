import { describe, expect, it } from "vitest";
import { addDoneDay, doneDays } from "./doneDays";
import { changeTaskLine, finishedOn, tickLine } from "./finish";
import { firstDay, keepDate, nextDay, readRepeat } from "./repeat";

const now = new Date(2026, 11, 29, 12, 0); // a Tuesday

describe("a rule for repeating", () => {
  it("is always written the same", () => {
    for (const [said, written] of [
      ["every day", "every day"], ["Every 3 days", "every 3 days"], ["every other week", "every 2 weeks"], ["every monday", "every week on Monday"], ["every thu, mon and fri", "every week on Monday, Thursday, Friday"],
      ["every 2 weeks on Monday", "every 2 weeks on Monday"], ["every workday", "every weekday"], ["every weekend", "every week on Saturday, Sunday"], ["every month on the 31st", "every month on the 31st"],
      ["every 2 days when done", "every 2 days when done"], ["every week after it is done", "every week when done"], ["every year", "every year"], ["every second month on the 2nd", "every 2 months on the 2nd"],
    ]) expect(readRepeat(said), said).toBe(written);
    for (const none of ["every", "every 0 days", "every person", "every month on the 32nd", "every day on Monday", "every day at noon", "day"]) expect(readRepeat(none), none).toBeNull();
  });

  it("gives the next day", () => {
    for (const [rule, due, done, next] of [
      ["every day", "2026-12-29", "2026-12-29", "2026-12-30"],
      ["every day", "2026-12-20", "2026-12-29", "2026-12-30"],
      ["every 3 days", "2026-12-27", "2026-12-29", "2026-12-30"],
      ["every 3 days when done", "2026-12-20", "2026-12-29", "2027-01-01"],
      ["every week", "2026-12-31", "2026-12-29", "2027-01-07"],
      ["every week on Monday, Thursday", "2026-12-28", "2026-12-28", "2026-12-31"],
      ["every week on Monday, Thursday", "2026-12-31", "2026-12-31", "2027-01-04"],
      ["every 2 weeks on Monday", "2026-12-28", "2026-12-29", "2027-01-11"],
      ["every weekday", "2027-01-01", "2027-01-01", "2027-01-04"],
      ["every month on the 31st", "2027-01-31", "2027-01-31", "2027-02-28"],
      ["every month on the 31st", "2027-02-28", "2027-02-28", "2027-03-31"],
      ["every year", "2028-02-29", "2028-02-29", "2029-02-28"],
    ]) expect(nextDay(rule, due, done), `${rule} from ${due}, done ${done}`).toBe(next);
    expect(nextDay("every week", null, "2026-12-29")).toBe("2027-01-05");
    expect([keepDate("every month", "2027-01-31"), keepDate("every month", "2027-01-15")]).toEqual(["every month on the 31st", "every month"]);
  });

  it("starts today, or on the first such day", () => {
    expect(["every day", "every week on Tuesday", "every week on Monday", "every weekday", "every month on the 5th", "every 2 weeks on Friday"].map((r) => firstDay(r, null, now))).toEqual([
      "2026-12-29", "2026-12-29", "2027-01-04", "2026-12-29", "2027-01-05", "2027-01-01",
    ]);
    expect([firstDay("every day", "09:00", now), firstDay("every day", "18:00", now)]).toEqual(["2026-12-30", "2026-12-29"]);
  });
});

describe("a task that is done and repeats", () => {
  it("comes back above the one that is done, with its parts open", () => {
    const source = "Text\n  - [ ] Clean 🔁 every week 📅 2026-12-29 ^c\n    - [x] floor ✅ 2026-12-29\n    - [ ] bath\n  - [ ] other";
    expect(tickLine(source, 0, now)).toBe(
      "Text\n  - [ ] Clean 🔁 every week 📅 2027-01-05 ^c\n    - [ ] floor\n    - [ ] bath\n  - [x] Clean 📅 2026-12-29 ✅ 2026-12-29\n    - [x] floor ✅ 2026-12-29\n    - [ ] bath\n  - [ ] other",
    );
  });

  it("stays done when it is opened and ticked again, and others are only ticked", () => {
    expect(tickLine("- [x] a 🔁 every day", 0, now)).toBe("- [ ] a 🔁 every day");
    expect(tickLine("- [ ] a 📅 2026-12-29", 0, now)).toBe("- [x] a 📅 2026-12-29");
    expect(tickLine("- [ ] a 🔁 every blue moon", 0, now)).toBe("- [x] a 🔁 every blue moon");
    expect(changeTaskLine("- [ ] a 🔁 every day", 0, (t) => finishedOn(t, "doing", now), "doing")).toBe("- [/] a 🔁 every day");
  });

  it("keeps the days it was done in the properties of its note", () => {
    const once = addDoneDay("To do\n", "2026-12-29");
    expect(once).toBe("---\ndone: [2026-12-29]\n---\nTo do\n");
    const twice = addDoneDay(addDoneDay(once, "2026-12-30"), "2026-12-30");
    expect(doneDays(twice)).toEqual(["2026-12-29", "2026-12-30"]);
    expect(addDoneDay("---\ntags: x\n---\nTo do\n", "2026-12-29")).toBe("---\ndone: [2026-12-29]\ntags: x\n---\nTo do\n");
  });
});
