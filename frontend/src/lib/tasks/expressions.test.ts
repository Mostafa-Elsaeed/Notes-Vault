import { describe, expect, it } from "vitest";
import { takeExpression, withExpressions } from "./expressions";
import { fieldsIn, shownValue } from "./fields";
import { parseQuick } from "./quick";

describe("an expression in the entry field", () => {
  const take = (text: string) => takeExpression(text, text.length);

  it("is taken out once a space comes after it", () => {
    expect(take("Read @Repeat:1d ")).toEqual({ kind: "repeat", written: "@Repeat:1d", text: "Read ", cursor: 5 });
    expect(take("Water ^every:10m ")).toMatchObject({ kind: "remind", written: "^every:10m" });
    expect(take("^1h30m ")).toMatchObject({ kind: "remind", text: "" });
    expect(takeExpression("Read @Repeat:1y1mo  a book", 19)).toMatchObject({ text: "Read a book", cursor: 5 });
  });

  it("stays while it is written, and when it can be read as it is", () => {
    for (const text of ["Read @Repeat:1d", "Read @Repeat:1", "Read @every monday ", "Call @5pm ", "Mail a@1d ", "Buy 2kg ", "Read @Repeat:5x "]) expect(take(text), text).toBeNull();
  });

  it("still counts", () => {
    const now = new Date(2026, 11, 30, 9, 0);
    expect(parseQuick(withExpressions("Read", { repeat: "@Repeat:1d", remind: "^10m" }), now)).toMatchObject({ title: "Read", repeat: "1d", remind: "10m", due: "2026-12-30" });
  });
});

describe("a field in a note", () => {
  it("is shown in words, whatever is written", () => {
    const shown = (text: string) => fieldsIn(text).map((f) => `${f.name} ${shownValue(f)}`);
    expect(shown("@Repeat:1d")).toEqual(["Repeat Every day"]);
    expect(shown("@Repeat:every week on Monday")).toEqual(["Repeat Every week on Monday"]);
    expect(shown("@Repeat:1h30m")).toEqual(["Repeat Every 1 hour 30 minutes"]);
    expect(shown("^Reminder:1h10m, ^Every:15m")).toEqual(["Reminder 1 hour 10 minutes before", "Every 15 minutes"]);
    expect(shown("^Reminder:0m")).toEqual(["Reminder At its time"]);
    expect(shown("^Every:1h")).toEqual(["Every hour"]);
  });
});
