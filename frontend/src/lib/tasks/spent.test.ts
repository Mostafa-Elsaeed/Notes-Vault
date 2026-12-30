import { describe, expect, it } from "vitest";
import { tickLine } from "./finish";
import { parseTask, writeTask } from "./format";
import { headOf } from "./note";
import { addSpent, minutesOf, readSpent, writeSpent } from "./spent";
import { convertSymbols } from "./symbols";

const now = new Date(2026, 11, 29, 12, 0);

describe("the time spent on a task", () => {
  it("is written in hours and minutes, also after a day", () => {
    expect([5, 60, 75, 1500].map(writeSpent)).toEqual(["5m", "1h", "1h15m", "25h"]);
    expect(["5m", "1h", "1h15m", "25h", undefined].map(minutesOf)).toEqual([5, 60, 75, 1500, 0]);
    expect([readSpent("90m"), readSpent("1h 5m"), readSpent("0m")]).toEqual(["1h30m", "1h5m", null]);
  });
  it("adds up", () => {
    expect(addSpent({ spent: "50m" }, 25)).toEqual({ spent: "1h15m" });
    expect(addSpent({}, 25)).toEqual({ spent: "25m" });
    expect(addSpent({}, 0)).toEqual({});
  });
  it("is kept in a line, with names and with the signs of Obsidian", () => {
    for (const text of ["Call Omar !Priority:High, @Spent:1h15m", "Call Omar 📅 2026-12-30 @Spent:25m", "Call Omar @Spent:25m ^abc"]) expect(writeTask(parseTask(text))).toBe(text);
  });
  it("is kept in the first line of a note", () => {
    expect(headOf("%Status:Doing, @Spent:1h15m, ~List:Home\n", now)).toMatchObject({ status: "doing", spent: "1h15m", list: "Home" });
  });
  it("is kept when a symbol is written behind it", () => {
    expect(convertSymbols("Call Omar @Spent:25m !high", now)?.text).toBe("Call Omar !Priority:High, @Spent:25m");
  });
  it("stays with the line that is done, and the next one starts without it", () => {
    expect(tickLine("- [ ] Water @Date:29/12/2026, @Repeat:every day, @Spent:25m", 0, now)).toBe("- [ ] Water @Date:30/12/2026, @Repeat:every day\n- [x] Water @Date:29/12/2026, @Done:29/12/2026, @Spent:25m");
  });
});
