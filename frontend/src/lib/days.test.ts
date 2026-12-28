import { describe, expect, it } from "vitest";
import { addMonths, dayAfterKey, firstWeekday, isoDay, monthDays } from "./days";

describe("the page of a month", () => {
  it("shows whole weeks", () => {
    const days = monthDays(2026, 1, 1).map(isoDay);
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-01-26", "2026-03-01", 35]);
    expect(monthDays(2026, 1, 0).map(isoDay)).toHaveLength(28);
    expect(firstWeekday("not a language!")).toBe(1);
  });

  it("can always have the same number of weeks", () => {
    expect(monthDays(2026, 1, 0, 6)).toHaveLength(42);
  });

  it("goes to the last day of a shorter month", () => {
    expect(isoDay(addMonths(new Date(2026, 0, 31), 1))).toBe("2026-02-28");
    expect(isoDay(addMonths(new Date(2026, 0, 15), -1))).toBe("2025-12-15");
  });
});

describe("the keys in a calendar", () => {
  // A Wednesday.
  const go = (key: string, firstDay = 1) => {
    const day = dayAfterKey(key, new Date(2026, 11, 30), firstDay);
    return day && isoDay(day);
  };

  it("move by days, weeks and months", () => {
    expect(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown"].map((k) => go(k))).toEqual([
      "2026-12-29", "2026-12-31", "2026-12-23", "2027-01-06", "2026-11-30", "2027-01-30",
    ]);
    expect(go("a")).toBeNull();
  });

  it("go to the ends of the week, wherever it starts", () => {
    expect([go("Home"), go("End")]).toEqual(["2026-12-28", "2027-01-03"]);
    expect([go("Home", 6), go("End", 6)]).toEqual(["2026-12-26", "2027-01-01"]);
  });
});
