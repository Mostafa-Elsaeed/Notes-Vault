import { expect, it } from "vitest";
import { answerTo } from "./answers";

// A Wednesday.
const NOW = new Date(2026, 11, 30, 18, 0);
const textOf = (q: string) => answerTo(q, NOW)?.text ?? null;
const long = (y: number, m: number, d: number) => new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

it("converts units, also by their full names", () => {
  expect(["10 ft in m", "5 km to miles", "100 F in C", "0 c in f", "2 GB in MB", "90 min in h", "1 pound to grams", "5,5 kg in lb", "1 gib in mb"].map(textOf)).toEqual([
    "3.048 m", "3.10686 mi", "37.7778 °C", "32 °F", "2000 MB", "1.5 h", "453.592 g", "12.1254 lb", "1073.7418 MB",
  ]);
  expect(["10 ft in kg", "10 people in room", "3 eggs to boil", "10 m in m"].map(textOf)).toEqual([null, null, null, null]);
});

it("counts days", () => {
  expect(["days until 31 Mar", "days till tomorrow", "weeks until 31 mar", "days since 1 dec", "how many days until 25 december 2027?", "days between 1 jan and 31 jan"].map(textOf)).toEqual([
    "91 days", "1 day", "13 weeks", "29 days", "360 days", "30 days",
  ]);
  expect(answerTo("days until 9 jan", NOW)?.note).toBe("1 week and 3 days");
});

it("finds a day", () => {
  expect(["monday in 3 weeks", "in 10 days", "2 weeks ago", "3 days before 1 jan", "31 mar + 2 weeks", "tomorrow - 1 month", "10 days from friday"].map(textOf)).toEqual([
    long(2027, 1, 18), long(2027, 1, 9), long(2026, 12, 16), long(2026, 12, 29), long(2027, 4, 14), long(2026, 11, 30), long(2027, 1, 11),
  ]);
  expect(answerTo("31 march", NOW)).toEqual({ text: long(2027, 3, 31), note: "In 91 days" });
});

it("leaves everything else alone", () => {
  expect(["", "tomorrow", "monday", "Call Omar in 3 weeks", "Buy milk tomorrow", "days until it is done", "12*3", "days", "1 jan 5pm", "note 2027"].map(textOf)).toEqual(Array(10).fill(null));
});
