import { describe, expect, it } from "vitest";
import { parseTask, plain, tagsOf, withDue, withoutTags, writeTask } from "./format";

const again = (text: string) => writeTask(parseTask(text));
const due = (text: string) => parseTask(text).due;

describe("the text of a task", () => {
  it("has a date, a time and a priority", () => {
    expect(parseTask("Call Omar #work ⏰ 9:30 ⏫ 📅 2026-12-29 ^call")).toMatchObject({ body: "Call Omar #work", due: "2026-12-29", time: "09:30", priority: "high", block: "^call" });
    expect(parseTask("Tiles [due:: 2026-12-30]")).toMatchObject({ body: "Tiles", due: "2026-12-30" });
  });

  it("is written the way Obsidian's Tasks plugin reads it, and keeps marks that the app does not use", () => {
    const text = "Water the plants 🔽 ➕ 2026-12-01 🔁 every week 📅 2026-12-30 ✅ 2026-12-29 ^x1";
    expect(again(text)).toBe(text);
    expect(again("Plan ⏳ 2026-12-30")).toBe("Plan ⏳ 2026-12-30");
  });

  it("is due on the day marked for it, or else on the first one in the sentence", () => {
    expect(due("Call before 2026-12-30")).toBe("2026-12-30");
    expect(due("About 2026-01-01 📅 2026-12-30")).toBe("2026-12-30");
    expect(due("Call ➕ 2026-12-01")).toBeNull();
    expect(due("Read https://example.org/2026-12-01/news")).toBeNull();
    expect(due("Part 12026-12-011")).toBeNull();
    expect(again("Call before 2026-12-30")).toBe("Call before 2026-12-30");
  });

  it("gets another day where the old one was", () => {
    const move = (text: string, day: string | null) => writeTask(withDue(parseTask(text), day));
    expect(move("Call before 2026-12-30, please", "2027-01-02")).toBe("Call before 2027-01-02, please");
    expect(move("Read https://a.b/2026-12-01 by 2026-12-30", "2027-01-02")).toBe("Read https://a.b/2026-12-01 by 2027-01-02");
    expect(move("Call ⏰ 17:00 📅 2026-12-30", "2027-01-02")).toBe("Call ⏰ 17:00 📅 2027-01-02");
    expect(move("Call ⏰ 17:00 📅 2026-12-30", null)).toBe("Call");
    expect(move("Call ⏳ 2026-12-30", null)).toBe("Call");
    expect(writeTask(withDue({ ...parseTask("Call before 2026-12-30"), body: "Call" }, "2027-01-02"))).toBe("Call @Date:02/01/2027");
    expect(move("Call", "2027-01-02")).toBe("Call @Date:02/01/2027");
  });

  it("is written with fields, and a line with signs keeps them", () => {
    const text = "Call #a !Priority:High, @Date:30/12/2026, @Time:5:00pm, ^Reminder:10m, @Repeat:every week, @Done:29/12/2026 ^x1";
    expect(parseTask(text)).toEqual({ body: "Call #a", due: "2026-12-30", inText: false, time: "17:00", priority: "high", remind: "10m", repeat: "every week", finished: "2026-12-29", other: [], block: "^x1" });
    expect(writeTask(parseTask(text))).toBe(text);
    expect(writeTask({ ...parseTask("Call 📅 2026-12-30"), priority: "low" })).toBe("Call 🔽 📅 2026-12-30");
  });

  it("is shown without the marks of Markdown and without tags", () => {
    expect(plain("**Call** [[People/Omar|Omar]] about [this](x.md)")).toBe("Call Omar about this");
    expect([tagsOf("#a call #work/x now #1"), withoutTags("#a call #work/x now")]).toEqual([["a", "work/x"], "call now"]);
  });
});
