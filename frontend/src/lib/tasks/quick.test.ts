import { describe, expect, it } from "vitest";
import { parseQuick } from "./quick";

// A Monday, in the middle of the day.
const now = new Date(2026, 11, 28, 12, 0);
const read = (text: string) => parseQuick(text, now);
const day = (text: string) => read(text).due;

describe("a task as it is typed", () => {
  it("has everything in one line", () => {
    expect(read("Call Omar tomorrow at 5pm !high #work ~Clients")).toEqual({ title: "Call Omar #work", due: "2026-12-29", time: "17:00", priority: "high", list: "Clients" });
    expect(read('Paint ~"New house" !2')).toMatchObject({ title: "Paint", list: "New house", priority: "medium", due: null });
  });

  it("knows days", () => {
    expect([day("a today"), day("a day after tomorrow"), day("a in 3 days"), day("a in two weeks"), day("a next month")]).toEqual(["2026-12-28", "2026-12-30", "2026-12-31", "2027-01-11", "2027-01-28"]);
    expect([day("a friday"), day("a on fri"), day("a next friday"), day("a monday"), day("a next sunday")]).toEqual(["2027-01-01", "2027-01-01", "2027-01-08", "2027-01-04", "2027-01-10"]);
    expect([day("a 5 jan"), day("a 30 December"), day("a March 3rd, 2028"), day("a 2027-02-03")]).toEqual(["2027-01-05", "2026-12-30", "2028-03-03", "2027-02-03"]);
    expect([day("a 31 feb"), day("a")]).toEqual([null, null]);
  });

  it("knows times, for the next time it is that late", () => {
    expect(read("a 17:30")).toMatchObject({ time: "17:30", due: "2026-12-28" });
    expect(read("a 9 am")).toMatchObject({ time: "09:00", due: "2026-12-29" });
    expect(read("a 12am friday")).toMatchObject({ time: "00:00", due: "2027-01-01" });
  });

  it("leaves words alone that only look like a day", () => {
    for (const text of ["Buy sun cream", "Read today's news", "See https://a.b/2026-12-30/tomorrow", "Pay 5 people", "May call"]) expect(read(text)).toMatchObject({ title: text, due: null, time: null });
    expect(parseQuick("Watch Tomorrow", now, true)).toMatchObject({ title: "Watch Tomorrow", due: null });
  });
});
