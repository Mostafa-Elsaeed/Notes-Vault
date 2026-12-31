import { parseQuick } from "./quick";
import { describe, expect, it } from "vitest";
import { parseTask } from "./format";
import { apart, changeHabitDay, habitDays, habitLabel, habitOf, lastWeeks, repeatOn } from "./habits";
import { USUAL_CHOICES } from "./reminderChoices";
import { remindersOf } from "./reminders";
import type { TaskItem } from "./vault";

/** Written in one line, with what is chosen for the rest. */
const newHabit = (text: string, chosen: string | null, time: string | null, now: Date) => {
  const quick = parseQuick(text, now);
  const repeat = quick.repeat ?? chosen;
  return quick.title && repeat ? habitOf(quick, repeat, time, now) : null;
};

/** A Tuesday. */
const now = new Date(2026, 11, 29, 12, 0);
const days = (repeat: string, done: string[]) => {
  const { streak, best } = habitDays(`---\ndone: [${done.map((d) => `2026-12-${d}`).join(", ")}]\n---\n`, repeat, now);
  return [streak, best];
};

describe("a streak", () => {
  it("counts days in a row, and is not over while today can still be done", () => {
    expect(days("every day", ["27", "28", "29"])).toEqual([3, 3]);
    expect(days("every day", ["26", "27", "28"])).toEqual([3, 3]);
    expect(days("every day", ["20", "21", "22", "23", "27"])).toEqual([0, 4]);
    expect(days("every day", [])).toEqual([0, 0]);
  });
  it("leaves out days that it is not for", () => {
    expect(days("every weekday", ["24", "25", "28"])).toEqual([3, 3]);
    expect(days("every week on Monday, Thursday", ["21", "24", "28"])).toEqual([3, 3]);
    expect(days("every week on Monday, Thursday", ["21", "28"])).toEqual([1, 1]);
    expect(days("every 3 days", ["22", "25", "27"])).toEqual([3, 3]);
  });
  it("counts once a week on any day", () => {
    expect(days("every week", ["07", "20", "21"])).toEqual([3, 3]);
    expect(days("every week", ["01", "13"])).toEqual([0, 2]);
  });
});

describe("a day of a habit", () => {
  const note = (date: string, done: string) => `---\ndone: [${done}]\n---\n%Status:Todo, @Date:${date}/12/2026, *Repeat:every day, ~List:Habits\n\n- [x] shoes\n`;
  const change = (source: string, day: string, isDone: boolean) => changeHabitDay(source, { name: "Run", now, list: "Habits" }, `2026-12-${day}`, isDone, now);
  it("is done, and is not done again", () => {
    const done = change(note("29", "2026-12-28"), "29", true)!;
    expect(done).toBe(note("30", "2026-12-28, 2026-12-29").replace("[x]", "[ ]"));
    expect(change(done, "29", false)).toBe(note("29", "2026-12-28").replace("[x]", "[ ]"));
  });
  it("can be added later, and does not move what is for today", () => {
    expect(change(note("27", "2026-12-26"), "27", true)).toBe(note("29", "2026-12-26, 2026-12-27"));
    expect(change(note("30", "2026-12-29"), "27", true)).toBe(note("30", "2026-12-27, 2026-12-29"));
  });
  it("is none without a rule", () => {
    expect(change("%Status:Todo", "29", true)).toBeNull();
    expect(change("Text", "29", true)).toBeNull();
  });
});

it("makes a habit of what was written, or of what was chosen", () => {
  expect(newHabit("Drink water", repeatOn([0, 1, 2, 3, 4, 5, 6]), "08:00", now)).toMatchObject({ body: "Drink water", repeat: "every day", due: "2026-12-29", time: "08:00" });
  expect(newHabit("Run every monday at 7am", repeatOn([2]), null, now)).toMatchObject({ body: "Run", repeat: "every week on Monday", due: "2027-01-04", time: "07:00" });
  expect(newHabit("Read", repeatOn([4, 1]), null, now)?.repeat).toBe("every week on Monday, Thursday");
  expect([newHabit(" ", repeatOn([1]), null, now), newHabit("Read", repeatOn([]), null, now)]).toEqual([null, null]);
  expect([repeatOn([]), repeatOn([1, 2, 3, 4, 5]), repeatOn([0, 6])]).toEqual([null, "every weekday", "every week on Saturday, Sunday"]);
});

it("says shortly when it is", () => {
  expect(["every week on Monday, Thursday", "every 2 weeks on Monday", "every day"].map(habitLabel)).toEqual(["Mon, Thu", "Every 2 weeks on Monday", "Every day"]);
});

it("shows whole weeks until this one", () => {
  const shown = lastWeeks(2, 1, now);
  expect([shown.length, shown[0], shown[13]]).toEqual([14, new Date(2026, 11, 21), new Date(2027, 0, 3)]);
});

it("reminds of a habit on its next days, too, also of one that was missed", () => {
  const item = (text: string, list: string) => ({ done: false, task: parseTask(text), title: "Run", path: "a.md", index: -1, list }) as TaskItem;
  const at = (text: string, list = ":Inbox") => remindersOf([item(text, list)], now).map((r) => new Date(r.at).getDate());
  expect(at("Run @Date:20/12/2026, @Time:5:00pm, *Repeat:every day").slice(0, 3)).toEqual([29, 30, 31]);
  expect(at("Run @Date:29/12/2026, @Time:5:00pm, *Repeat:every week")).toEqual([29, 5, 12]);
  expect(at("Run @Date:29/12/2026, @Time:5:00pm, *Repeat:every week", "Home")).toEqual([29]);
});

describe("a habit for more than once a day", () => {
  const note = (time: string, done: string) => `${done && `---\ndone: [${done}]\n---\n`}%Status:Todo, @Date:29/12/2026, @Time:${time}, *Repeat:45m, ~List:Habits\n`;
  const change = (source: string, isDone: boolean, day = "2026-12-29") => changeHabitDay(source, { name: "Drink", now, list: "Habits" }, day, isDone, now);
  it("counts each time, and is there again a little later", () => {
    const once = change(note("11:30am", ""), true)!;
    expect(once).toBe(note("12:15pm", "2026-12-29"));
    const twice = change(once, true)!;
    expect(twice).toBe(note("1:00pm", "2026-12-29x2"));
    expect(change(twice, false)).toBe(note("1:00pm", "2026-12-29"));
    expect(change(once, true, "2026-12-28")).toBe(note("12:15pm", "2026-12-28, 2026-12-29"));
    expect(habitDays(twice, "45m", now)).toMatchObject({ streak: 1, counts: new Map([["2026-12-29", 2]]) });
  });
  it("is made from a sentence or a chosen length", () => {
    expect(newHabit("Drink water every 45 minutes", null, null, now)).toMatchObject({ body: "Drink water", repeat: "45m", due: "2026-12-29", time: "12:45" });
    expect(newHabit("Stretch", "2h", "09:00", now)).toMatchObject({ due: "2026-12-29", time: "13:00" });
    expect(newHabit("Stretch", "2h", "18:00", now)).toMatchObject({ due: "2026-12-29", time: "18:00" });
  });
  it("reminds each time, but not of every second, and leaves room for others", () => {
    const at = (repeat: string, list = ":Inbox", choices = USUAL_CHOICES) => remindersOf([{ done: false, task: parseTask(`Drink @Date:29/12/2026, @Time:11:30am, *Repeat:${repeat}`), title: "Drink", path: "a.md", index: -1, list } as TaskItem], now, choices).map((r) => (r.at - now.getTime()) / 60_000);
    expect(at("45m").slice(0, 4)).toEqual([-30, 15, 60, 105]);
    expect(at("45m", "Home").slice(0, 2)).toEqual([-30, 15]);
    expect(at("45m", ":Inbox", { ...USUAL_CHOICES, sleep: { ...USUAL_CHOICES.sleep, on: false } })).toHaveLength(100);
    const fast = at("1s");
    expect(fast.slice(2).every((t, i) => t - fast[i + 1] > 0.99)).toBe(true);
  });
});

it("keeps habits apart from tasks, with the parts in their notes", () => {
  const of = (path: string, list: string | null, index: number, text: string) => ({ path, list, index, task: parseTask(text) }) as TaskItem;
  const read = of("Habits/Inbox/Read.md", ":Inbox", -1, "Read, *Repeat:every day");
  const part = of("Habits/Inbox/Read.md", ":Inbox", 0, "ten pages");
  const once = of("Habits/Inbox/Buy a book.md", ":Inbox", -1, "Buy a book");
  const bins = of("Tasks/Home/Bins.md", "Home", -1, "Bins, *Repeat:every week");
  expect(apart([read, part, once, bins])).toEqual({ tasks: [once, bins], habits: [read, part] });
});
