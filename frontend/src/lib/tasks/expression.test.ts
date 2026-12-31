import { expect, it } from "vitest";
import { expressionOf, understood } from "./expression";
import { parseQuick } from "./quick";
import { repeatOn } from "./habits";
import { weekdaysOf, writeShort } from "./repeat";

const now = new Date(2026, 11, 30, 9, 0);
const said = (text: string) => expressionOf(parseQuick(text, now)).map((p) => p.text).join(" ");

it("says in symbols what was understood", () => {
  expect(said("Call Omar tomorrow 7pm ^10m every monday and friday !high ~Home #work")).toBe("Call Omar @31/12/2026 @7:00pm ^10m *monday, friday !high ~Home #work");
  expect(said("Water ^every:20m *daily ~\"New house\" %doing")).toMatch(/^Water @30\/12\/2026 .*\^every:20m \*daily %doing ~"New house"$/);
  expect(expressionOf(parseQuick("", now))).toEqual([]);
});

it("is understood the same way again", () => {
  for (const text of ["Call Omar tomorrow 7pm ^10m *2w !high ~Home #work", "Swim *month on the 5th @6am ^0m", "Pay @30/1/2027 ^1mo *1y", "Read *3 days when done #a #b"]) {
    const [first, again] = [parseQuick(text, now), parseQuick(said(text), now)];
    expect({ ...again, marks: [] }, said(text)).toEqual({ ...first, marks: [] });
  }
});

it("understands what is written for a button", () => {
  expect([understood("remind", "45 min"), understood("remind", "every 20m"), understood("remind", "soon")]).toEqual(["^45m", "^every:20m", null]);
  expect([understood("repeat", "2 weeks"), understood("repeat", "*weekly"), understood("repeat", "often")]).toEqual(["*2 weeks", "*weekly", null]);
  expect([understood("list", "New house"), understood("tag", "Health and fitness"), understood("tag", " ")]).toEqual(['~"New house"', "#Health-and-fitness", null]);
});

it("knows the days of the week of a rule", () => {
  expect(["every monday, friday", "every weekday", "every day", "every 2 weeks on Monday"].map(weekdaysOf)).toEqual([[1, 5], [1, 2, 3, 4, 5], [], []]);
  expect([writeShort(repeatOn([1, 5])!), writeShort(repeatOn([1, 2, 3, 4, 5])!)]).toEqual(["*monday, friday", "*weekday"]);
});
