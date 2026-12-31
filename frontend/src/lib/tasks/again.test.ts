import { describe, expect, it } from "vitest";
import { againOf, readEarly, understandEarly } from "./early";
import { fieldsIn, shownValue } from "./fields";
import { parseTask, writeTask } from "./format";
import { habitOf } from "./habits";
import { headOf, noteFor } from "./note";
import { parseQuick } from "./quick";
import { remindersOf } from "./reminders";
import { remindLabel, suggest, symbolAt } from "./suggest";
import { convertSymbols } from "./symbols";
import type { TaskItem } from "./vault";

/** Written in one line, with what is chosen for the rest. */
const newHabit = (text: string, chosen: string | null, time: string | null, now: Date) => {
  const quick = parseQuick(text, now);
  const repeat = quick.repeat ?? chosen;
  return quick.title && repeat ? habitOf(quick, repeat, time, now) : null;
};

const now = new Date(2026, 11, 30, 10, 20);

describe("a reminder that comes again and again", () => {
  it("is written with ^every, or in words", () => {
    for (const text of ["Drink water ^every:15m", "Drink water ^every 15m", "Drink water ^Every: 15 min", "Drink water remind me every 15 minutes", "^every:15m Drink water"]) {
      expect(parseQuick(text, now), text).toMatchObject({ title: "Drink water", remind: "every 15m", repeat: null, due: "2026-12-30", time: "10:35" });
    }
    expect(parseQuick("Call Omar tomorrow 5pm ^every:10m", now)).toMatchObject({ title: "Call Omar", remind: "every 10m", due: "2026-12-31", time: "17:00" });
    expect(parseQuick("Drink water every 15 minutes", now)).toMatchObject({ remind: null, repeat: "15m" });
    expect(parseQuick("Go ^10m tomorrow", now).remind).toBe("10m");
    expect(parseQuick("Go ^every:0m", now).remind).toBeNull();
  });
  it("is kept in all notes in the same form", () => {
    const text = "Drink @Date:30/12/2026, @Time:10:35am, ^Every:1h30m";
    expect(convertSymbols("Drink ^every:90m @10:35am", now)?.text).toBe(text);
    expect(writeTask(parseTask(text))).toBe(text);
    expect(parseTask(text).remind).toBe("every 1h30m");
    expect(fieldsIn(text).map((f) => [f.name, shownValue(f)]).at(-1)).toEqual(["Every", "1 hour 30 minutes"]);
    expect(writeTask(parseTask("Drink ⏰ 10:35 🔔 every 15m 📅 2026-12-30"))).toBe("Drink ⏰ 10:35 🔔 every 15m 📅 2026-12-30");
    const note = noteFor(parseTask(text), "todo", "", "Home").text;
    expect(note).toBe("%Status:Todo, @Date:30/12/2026, @Time:10:35am, ^Every:1h30m, ~List:Home\n");
    expect(headOf(note, now)).toMatchObject({ remind: "every 1h30m", time: "10:35" });
    expect(headOf("^every:15m\n", now)).toMatchObject({ remind: "every 15m", due: "2026-12-30", time: "10:35" });
  });
  it("is understood in the choice, and has a name", () => {
    expect(["every 90 min", "^every:15m", "15m before", "often"].map(understandEarly)).toEqual(["every 1h30m", "every 15m", "15m", null]);
    expect([againOf("every 15m"), againOf("15m"), againOf(null), readEarly("every 60m")]).toEqual(["15m", null, null, "every 1h"]);
    expect(["every 15m", "every 1h", "every 1h30m", "15m"].map((r) => remindLabel(r, true))).toEqual(["Every 15 minutes until done", "Every hour until done", "Every 1 hour 30 minutes until done", "15 minutes before"]);
  });
  it("is suggested", () => {
    const found = (text: string) => suggest(symbolAt(text, text.length)!, { quick: parseQuick(text, now), lists: [], tags: [], now }).map((s) => s.insert);
    expect(found("Drink ^")).toEqual(expect.arrayContaining(["^10m", "^every:15m"]));
    expect(found("Drink ^ev")).toEqual(["^every:15m", "^every:30m", "^every:1h"]);
    expect(found("Drink ^every:2")).toEqual(expect.arrayContaining(["^every:2h", "^every:2m"]));
  });
});

describe("its times", () => {
  const times = (text: string, list: string | null = null, at = now) =>
    remindersOf([{ done: false, task: parseTask(text), title: "Drink", path: "a.md", index: list ? -1 : 0, list } as TaskItem], at).map(({ at }) => {
      const d = new Date(at);
      return `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    });
  it("go on from the time of the task until the night, and on the next day from the morning on", () => {
    const all = times("Drink @Date:30/12/2026, @Time:12:00pm, ^Every:1h");
    expect(all.slice(0, 3)).toEqual(["30 12:00", "30 13:00", "30 14:00"]);
    expect(all.slice(10, 12)).toEqual(["30 22:00", "31 9:00"]);
    expect(times("Drink @Date:30/12/2026, @Time:10:00am, ^Every:15m").slice(0, 2)).toEqual(["30 10:30", "30 10:45"]);
    expect(times("Drink @Date:28/12/2026, @Time:5:00pm, ^Every:1h").slice(0, 2)).toEqual(["30 11:00", "30 12:00"]);
    expect(times("Drink @Date:30/12/2026, @Time:11:00pm, ^Every:30m").slice(0, 3)).toEqual(["30 23:00", "30 23:30", "31 9:00"]);
  });
  it("leave room for other tasks", () => {
    expect(times("Drink @Date:30/12/2026, @Time:12:00pm, ^Every:1m")).toHaveLength(100);
  });
  it("are only on the days of a habit, each from its time on", () => {
    const { remind, repeat, due, time } = newHabit("Drink water ^every:2h", "every day", null, now)!;
    expect({ remind, repeat, due, time }).toEqual({ remind: "every 2h", repeat: "every day", due: "2026-12-30", time: null });
    expect(times("Drink @Date:30/12/2026, *Repeat:every day, ^Every:4h", ":Inbox").slice(0, 5)).toEqual(["30 13:00", "30 17:00", "30 21:00", "31 9:00", "31 13:00"]);
    expect(times("Run @Date:31/12/2026, @Time:6:00pm, *Repeat:every week, ^Every:2h", ":Inbox").slice(0, 4)).toEqual(["31 18:00", "31 20:00", "31 22:00", "7 18:00"]);
    expect(newHabit("Drink water at 8am ^every:2h", "every day", null, now)).toMatchObject({ time: "08:00" });
  });
});
