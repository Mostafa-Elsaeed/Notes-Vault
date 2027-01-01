import { describe, expect, it } from "vitest";
import { parseQuick } from "./quick";
import { readShort, writeShort } from "./repeat";
import { suggest, symbolAt } from "./suggest";

// A Wednesday.
const now = new Date(2026, 11, 30, 9, 0);
const read = (text: string, symbolsOnly = false) => {
  const { title, repeat } = parseQuick(text, now, { symbolsOnly });
  return [title, repeat];
};

describe("a rule after a star", () => {
  it("needs no more words than it has to", () => {
    expect(read("Read *daily")).toEqual(["Read", "every day"]);
    expect(read("Clean *2w ~Home")).toEqual(["Clean", "2w"]);
    expect(read("Swim *monday and thursday at 7pm")).toEqual(["Swim", "every week on Monday, Thursday"]);
    expect(read("Pay *month on the 5th !high")).toEqual(["Pay", "every month on the 5th"]);
    expect(read("Water *3 days when done")).toEqual(["Water", "every 3 days when done"]);
    expect(read("*weekdays Stand up")).toEqual(["Stand up", "every weekday"]);
    expect(read("Stretch *Repeat:1h30m")).toEqual(["Stretch", "1h30m"]);
    expect(read("Read *every day", true)).toEqual(["Read", "every day"]);
  });

  it("is still understood with an @, and in words", () => {
    expect(read("Read @every day", true)).toEqual(["Read", "every day"]);
    expect(read("Read @Repeat:1d", true)).toEqual(["Read", "1d"]);
    expect(read("Read every day")).toEqual(["Read", "every day"]);
  });

  it("is not a word in italics, a sum or a box", () => {
    for (const text of ["Read *daily* news", "It is *every day the same* here", "5 * 3 days", "Buy *new shoes", "**daily** plan"]) expect(read(text, true)).toEqual([text, null]);
  });

  it("is written as short as it can be read", () => {
    for (const rule of ["every day", "every week", "every monday", "every 3 days when done", "30m", "every weekday", "every week on Monday, Friday"]) expect(readShort(writeShort(rule).slice(1)), rule).toBe(readShort(rule));
    expect(["every day", "every monday", "1y1mo"].map(writeShort)).toEqual(["*daily", "*monday", "*1y1mo"]);
  });
});

describe("suggestions after a star", () => {
  const at = (text: string) => suggest(symbolAt(text, text.length)!, { quick: parseQuick(text, now), lists: [], tags: [], now });
  const inserts = (text: string) => at(text).map((s) => s.insert);
  it("begin with the usual ones", () => {
    expect(inserts("a *").slice(0, 5)).toEqual(["*daily", "*weekday", "*weekly", "*monthly", "*yearly"]);
    expect(at("a *")[0]).toMatchObject({ kind: "repeat", title: "Every day" });
  });
  it("follow what is typed", () => {
    expect(inserts("a *mon")).toEqual(["*monthly", "*monday"]);
    expect(inserts("a *dai")).toEqual(["*daily"]);
    expect(inserts("a *2")).toEqual(expect.arrayContaining(["*2 hours", "*2 weeks", "*2 days when done"]));
    expect(inserts("a *every we")).toContain("*weekly");
    expect(inserts("a @every mon")).toContain("*monday");
    expect([inserts("a *daily"), inserts("a *daily *")]).toEqual([[], []]);
  });
  it("are understood when they are chosen", () => {
    for (const text of ["a *", "a *2", "a *1h", "a *every "]) for (const { insert } of at(text)) expect(read(`a ${insert}`)[0], insert).toBe("a");
  });
});
