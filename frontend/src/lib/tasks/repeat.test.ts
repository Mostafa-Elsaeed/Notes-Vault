import { describe, expect, it } from "vitest";
import { doneCounts, doneDays, withDoneDay } from "./doneDays";
import { changeTaskLine, finishedOn, tickLine } from "./finish";
import { parseTask, writeTask } from "./format";
import { parseQuick } from "./quick";
import { firstDay, firstMoment, isByClock, keepDate, lastDay, nextDay, nextMoment, readRepeat, repeatLabel } from "./repeat";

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
    const once = withDoneDay("To do\n", "2026-12-29", 1);
    expect(once).toBe("---\ndone: [2026-12-29]\n---\nTo do\n");
    const twice = withDoneDay(withDoneDay(once, "2026-12-30", 1), "2026-12-30", 1);
    expect(doneDays(twice)).toEqual(["2026-12-29", "2026-12-30"]);
    expect(withDoneDay("---\ntags: x\n---\nTo do\n", "2026-12-29", 1)).toBe("---\ndone: [2026-12-29]\ntags: x\n---\nTo do\n");
  });
});

describe("a length of time", () => {
  it("is a rule with any of its units", () => {
    for (const [said, written, label] of [
      ["1y1mo1d1h1m1s", "1y1mo1d1h1m1s", "Every 1 year 1 month 1 day 1 hour 1 minute 1 second"], ["30m", "30m", "Every 30 minutes"], ["every 30 minutes", "30m", "Every 30 minutes"], ["every hour", "1h", "Every hour"],
      ["90 min", "1h30m", "Every 1 hour 30 minutes"], ["every 1h30m when done", "1h30m when done", "Every 1 hour 30 minutes when done"], ["1d", "1d", "Every day"], ["2w", "2w", "Every 2 weeks"], ["every 2 days", "every 2 days", "Every 2 days"],
      ["every 2 days and 3 hours", "2d3h", "Every 2 days 3 hours"], ["every minute", "1m", "Every minute"], ["every second week", "every 2 weeks", "Every 2 weeks"], ["every 5 mondays", null, ""], ["0m", null, ""], ["1x", null, ""], ["m", null, ""],
    ] as const) {
      expect(readRepeat(said), said).toBe(written);
      if (written) expect([readRepeat(written), repeatLabel(written)]).toEqual([written, label]);
    }
    expect(["30m", "1d12h", "1d", "1y1mo1d", "every day"].map(isByClock)).toEqual([true, true, false, false, false]);
  });

  it("goes on from its last time, and leaves out what was missed", () => {
    const next = (repeat: string, due: string | null, time: string | null) => Object.values(nextMoment(repeat, { due, time }, now)).join(" ");
    expect(next("45m", "2026-12-29", "11:30")).toBe("2026-12-29 12:15");
    expect(next("45m", "2026-12-29", "12:30")).toBe("2026-12-29 13:15");
    expect(next("45m when done", "2026-12-29", "11:30")).toBe("2026-12-29 12:45");
    expect(next("5h", "2026-12-29", "20:00")).toBe("2026-12-30 01:00");
    expect(next("30m", null, null)).toBe("2026-12-29 12:30");
    expect(next("7m", "2025-12-29", "11:59")).toMatch(/^2026-12-29 12:0[0-7]$/);
    expect(next("1y1mo1d1h1m1s", "2026-12-29", "12:00")).toBe("2028-01-30 13:01:01");
    expect(next("1mo", "2026-12-29", "09:00")).toBe("2027-01-29 09:00");
    expect(next("1mo1d", "2026-12-29", "09:00")).toBe("2027-01-30 09:00");
    expect([lastDay("45m", "2026-12-29"), lastDay("1d12h", "2026-12-29"), keepDate("1mo", "2027-01-31")]).toEqual(["2026-12-30", "2026-12-31", "every month on the 31st"]);
  });

  it("does not take long for every second since last year", () => {
    const start = performance.now();
    expect(nextMoment("1s", { due: "2025-12-29", time: "12:00" }, now)).toEqual({ due: "2026-12-29", time: "12:00:01" });
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("begins at its time, or after the first length", () => {
    expect([firstMoment("30m", null, now), firstMoment("30m", "18:00", now), firstMoment("1h", "09:30", now)].map((m) => m.time)).toEqual(["12:30", "18:00", "12:30"]);
    expect(parseQuick("Stretch @Repeat:1h30m", now)).toMatchObject({ title: "Stretch", repeat: "1h30m", due: "2026-12-29", time: "13:30" });
    expect(parseQuick("Stretch every 20 minutes", now)).toMatchObject({ title: "Stretch", repeat: "20m", time: "12:20" });
    expect(parseQuick("Stretch @tomorrow @Repeat:2h", now)).toMatchObject({ due: "2026-12-30", time: "09:00" });
    expect(parseQuick("Enjoy every minute", now)).toMatchObject({ title: "Enjoy every minute", repeat: null });
  });

  it("is kept in the line of a task, and comes back on the same day", () => {
    const line = "Stretch @Date:29/12/2026, @Time:11:45am, @Repeat:30m";
    expect(writeTask(parseTask(line))).toBe(line);
    expect(tickLine(`- [ ] ${line}`, 0, now)).toBe("- [ ] Stretch @Date:29/12/2026, @Time:12:15pm, @Repeat:30m\n- [x] Stretch @Date:29/12/2026, @Time:11:45am, @Done:29/12/2026");
    const signs = "Stretch ⏰ 11:45:30 🔁 1h10s 📅 2026-12-29";
    expect(writeTask(parseTask(signs))).toBe(signs);
    expect(tickLine(`- [ ] ${signs}`, 0, now)).toContain("- [ ] Stretch ⏰ 12:45:40 🔁 1h10s 📅 2026-12-29\n");
    expect(parseTask("a @Date:29/12/2026, @Time:5:00:30pm").time).toBe("17:00:30");
  });

  it("counts how often it was done on a day", () => {
    const source = withDoneDay("Text\n", "2026-12-29", 3);
    expect(source).toBe("---\ndone: [2026-12-29x3]\n---\nText\n");
    expect([doneDays(source), doneCounts(source).get("2026-12-29")]).toEqual([["2026-12-29"], 3]);
  });
});
