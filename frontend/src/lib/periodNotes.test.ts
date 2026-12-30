import { expect, it } from "vitest";
import { type Period, periodNotes } from "./periodNotes";

const vault = (...paths: string[]) => ({ getMarkdownFiles: () => paths.map((path) => ({ path })) as never });
const findOf = (period: Period) => (settings: string, ...paths: string[]) => periodNotes(vault(...paths), settings, period)(new Date(2026, 11, 5));
const find = findOf("day");

it("finds the daily note or names a new one like Obsidian", () => {
  expect(find("{}")).toBe("2026-12-05.md");
  expect(find("{}", "Diary/2026/2026-12-05.md", "Diary/2026-12-05.md")).toBe("Diary/2026-12-05.md");
  expect(find('{"folder":"/Diary/"}')).toBe("Diary/2026-12-05.md");
  expect(find('{"folder":"D","format":"YYYY/MM/DD-MM-YYYY"}')).toBe("D/2026/12/05-12-2026.md");
  expect(find('{"format":"dddd"}')).toBe("2026-12-05.md");
  for (const damaged of ["", "null", "{"]) expect(find(damaged)).toBe("2026-12-05.md");
});

it("does not take the note of another month when the name is only the day", () => {
  expect(find('{"format":"YYYY/MM/DD"}', "2026/11/05.md")).toBe("2026/12/05.md");
});

it("finds the note of a month in the same way", () => {
  const month = findOf("month");
  expect(month("")).toBe("2026-12.md");
  expect(month('{"folder":"Months"}', "2026-12-05.md", "2026-11.md")).toBe("Months/2026-12.md");
  expect(month('{"folder":"Months"}', "Diary/2026-12.md")).toBe("Diary/2026-12.md");
  expect(month('{"format":"YYYY/MM"}', "2025/12.md")).toBe("2026/12.md");
  expect(month('{"format":"YYYY-MM-DD"}')).toBe("2026-12.md");
});
