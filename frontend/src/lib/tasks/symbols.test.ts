import { expect, it } from "vitest";
import { convertSymbols, taskAtLine } from "./symbols";

const now = new Date(2026, 11, 28, 12, 0);
const marks = (text: string) => convertSymbols(text, now)?.text ?? null;

it("makes marks of the symbols in a line", () => {
  expect(marks("Call mom @today 6pm ^20m !high #family")).toBe("Call mom #family !Priority:High, @Date:28/12/2026, @Time:6:00pm, ^Reminder:20m");
  expect(marks("Call mom @friday")).toBe("Call mom @Date:01/01/2027");
  expect(marks("Call @9am")).toBe("Call @Date:29/12/2026, @Time:9:00am");
  expect(marks("Pay @1/2/2027 ^1mo2d")).toBe("Pay @Date:01/02/2027, ^Reminder:1mo2d");
  expect(convertSymbols('Clean ~"New house" !low', now)).toEqual({ text: "Clean !Priority:Low", list: "New house", status: null });
  expect(convertSymbols("Clean %doing", now)).toEqual({ text: "Clean", list: null, status: "doing" });
  expect(marks("Clean !Priority:Low, @Date:29/12/2026")).toBeNull();
  expect(marks("Clean !Priority:Low, @Date:29/12/2026 @5pm")).toBe("Clean !Priority:Low, @Date:29/12/2026, @Time:5:00pm");
});

it("leaves words without a symbol alone", () => {
  for (const text of ["Call Omar tomorrow at 5pm", "Read the high priority list", "Wow !", "Mail a@b.com", "~~old~~ new", "Remind me 2 days before", "See ^a1b2c3", "a #tag", "@today"]) expect(marks(text), text).toBeNull();
  expect(marks("Report of monday @tomorrow")).toBe("Report of monday @Date:29/12/2026");
});

it("changes the marks that are there, and keeps the others", () => {
  expect(marks("Call 🔁 every day 📅 2026-12-30 ^x1 @5pm")).toBe("Call ⏰ 17:00 🔁 every day 📅 2026-12-30 ^x1");
  expect(marks("Call @5pm 🔁 every day 📅 2026-12-30")).toBe("Call ⏰ 17:00 🔁 every day 📅 2026-12-30");
  expect(marks("Call ⏫ 📅 2026-12-30 @today !low")).toBe("Call 🔽 📅 2026-12-28");
});

it("finds the task of a line, and none in code", () => {
  const source = "Text\n  - [ ] a @today\n```\n- [ ] b\n```\n1. [x]  c";
  expect([0, 1, 3, 5].map((line) => taskAtLine(source, line))).toEqual([null, { index: 0, text: "a @today", from: 8 }, null, { index: 1, text: "c", from: 8 }]);
});
