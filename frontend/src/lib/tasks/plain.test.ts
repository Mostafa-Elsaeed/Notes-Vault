import { expect, it } from "vitest";
import { readPlain, splitChosen } from "./plain";
import { parseQuick } from "./quick";

const now = new Date(2026, 11, 31, 9);
const read = (text: string) => parseQuick(text, now);

it("leaves symbols and days that are typed in the name", () => {
  const typed = "Meet @tomorrow 5pm !high ~Home *daily ^10m %done";
  expect(readPlain(typed, "", read)).toMatchObject({ title: typed, due: null, time: null, priority: null, list: null, repeat: null, remind: null, status: null, marks: [] });
});

it("takes what the buttons chose, and tags from the text", () => {
  const quick = readPlain("Call Omar #work", "@2027-01-05 !high ~Home", read);
  expect(quick).toMatchObject({ title: "Call Omar #work", due: "2027-01-05", priority: "high", list: "Home" });
  expect(quick.marks.map((m) => m.kind).sort()).toEqual(["day", "list", "priority", "tag"]);
});

it("splits an idea into its name and what is chosen with it", () => {
  expect(splitChosen("Read 20 pages *daily", read)).toEqual({ text: "Read 20 pages", chosen: "*daily" });
});
