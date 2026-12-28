import { expect, it } from "vitest";
import { dailyNotes } from "./dailyNote";

const vault = (...paths: string[]) => ({ getMarkdownFiles: () => paths.map((path) => ({ path })) as never });
const find = (settings: string, ...paths: string[]) => dailyNotes(vault(...paths), settings)(new Date(2026, 11, 5));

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
