import { expect, it } from "vitest";
import { MARKDOWN_GUIDE, TASK_GUIDE } from "./symbolGuide";
import { parseQuick } from "./tasks/quick";

const now = new Date(2026, 11, 28, 12, 0);
const read = (text: string) => parseQuick(`Call ${text}`, now, { symbolsOnly: true });

it("explains only symbols of tasks that are understood", () => {
  for (const { write, kind } of TASK_GUIDE) {
    const quick = read(write);
    expect(quick.marks.map((m) => m.kind), write).toContain(kind);
    if (kind !== "tag") expect(quick.title, write).toBe("Call");
  }
});

it("names other ways of writing that are understood, too", () => {
  for (const day of ["tomorrow", "friday", "next week", "in 3 days", "5 jan", "2027-01-05"]) expect(read(`@${day}`), day).toMatchObject({ title: "Call", due: expect.any(String) });
  expect(read("@18:00")).toMatchObject({ title: "Call", time: "18:00" });
  for (const early of ["1h10m", "1d2h30m", "1mo2d", "1w", "1y"]) expect(read(`@today 6pm ^${early}`).remind, early).toBe(early);
  expect(["!high", "!medium", "!low", "!1", "!2", "!3"].map((p) => read(p).priority)).toEqual(["high", "medium", "low", "high", "medium", "low"]);
  expect(read('~"New house"').list).toBe("New house");
});

it("has no example twice in a group", () => {
  for (const { entries } of MARKDOWN_GUIDE) expect(new Set(entries.map((e) => e.write)).size).toBe(entries.length);
});
