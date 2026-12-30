import { expect, it } from "vitest";
import { before, beforeLabel, endings, isWholeDays, readEarly, understandEarly } from "./early";

it("reads any mix of units, and writes the same length the same", () => {
  const read = ["15m", "1h10m", "1h30", "90 min", "24h", "1d2h30m", "1mo2d3h20m", "1y3mo2d^10m", "1 year, 3 months and 2 days", "14mo", "14d", "10d", "0m", "5"].map(readEarly);
  expect(read).toEqual(["15m", "1h10m", "1h30m", "1h30m", "1d", "1d2h30m", "1mo2d3h20m", "1y3mo2d10m", "1y3mo2d", "1y2mo", "2w", "10d", "0m", "5m"]);
  expect(beforeLabel("1y3mo2d10m")).toBe("1 year 3 months 2 days 10 minutes before");
});

it("understands what is written in a field", () => {
  expect(["1d2h", "^1h10m", "2 hours and 5 minutes before", " 45 "].map(understandEarly)).toEqual(["1d2h", "1h10m", "2h5m", "45m"]);
  expect(["", "soon", "1x", "1h later"].map(understandEarly)).toEqual([null, null, null, null]);
});

it("counts back on the calendar", () => {
  const at = new Date(2027, 2, 31, 18, 0);
  expect(before(at, "1mo")).toEqual(new Date(2027, 1, 28, 18, 0));
  expect(before(new Date(2027, 2, 1, 18, 0), "1mo")).toEqual(new Date(2027, 1, 1, 18, 0));
  expect(before(at, "1y3mo2d10m")).toEqual(new Date(2025, 11, 29, 17, 50));
  expect(before(at, "1d2h30m")).toEqual(new Date(2027, 2, 30, 15, 30));
  expect(before(new Date(2027, 0, 1, 0, 30), "1h")).toEqual(new Date(2026, 11, 31, 23, 30));
});

it("knows what fits a task without a time", () => {
  expect(["0m", "1d", "1mo", "1w", "1h", "1d2h"].map(isWholeDays)).toEqual([true, true, true, true, false, false]);
});

it("offers the units that can follow", () => {
  expect(endings("15")).toEqual(["15m", "15h", "15d", "15w", "15mo", "15y"]);
  expect(endings("1y3")).toEqual(["1y3mo", "1y3w", "1y3d", "1y3h", "1y3m"]);
  expect(endings("1h10")).toEqual(["1h10m"]);
  expect([endings("1h"), endings("")]).toEqual([null, null]);
});
