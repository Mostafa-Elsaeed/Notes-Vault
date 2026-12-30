import { describe, expect, it } from "vitest";
import { changeHead, detailsOf, headFor, headOf, hiddenDays, startOf, nameFor, noteFor, pinDay, withDetails, writeHead } from "./note";

const now = new Date(2026, 11, 29, 10);
const head = (text: string) => headOf(text, now);

describe("the first line of a task's note", () => {
  it("is understood in plain words", () => {
    expect(head("high priority, remind me with it at 3 pm 1/1/2027")).toMatchObject({ status: "todo", priority: "high", due: "2027-01-01", time: "15:00" });
    expect(head("In progress, low priority. Due on friday #work")).toMatchObject({ status: "doing", priority: "low", due: "2027-01-01", tags: ["work"] });
    expect(head("Done on 2026-12-28, 2026-12-30")).toMatchObject({ status: "done", finished: "2026-12-28", due: "2026-12-30" });
    expect(head("---\ncolor: red\n---\n\nPriority: medium\n\nText")).toMatchObject({ priority: "medium", line: "Priority: medium" });
    expect(head("due 1/1/2027 at 3pm, remind me 1 hour 10 minutes before")).toMatchObject({ time: "15:00", remind: "1h10m" });
    expect(head("due 1/1/2027 at 3pm, remind me 10 minutes before")).toMatchObject({ due: "2027-01-01", time: "15:00", remind: "10m" });
    expect([head("remind me 1/1/2027")?.remind, head("due 1/1/2027, to do")?.remind, head("1/1/2027 ^1d")?.remind]).toEqual(["0m", null, "1d"]);
    expect(head("to do")).toMatchObject({ status: "todo", due: null, priority: null });
    expect(head("!high tomorrow 5pm")).toMatchObject({ priority: "high", due: "2026-12-30", time: "17:00" });
  });
  it("is only one when every word is understood", () => {
    for (const text of ["", "# To do", "Things to do at home", "- [ ] today", "We finished on 2026-12-28 with Omar", "Buy milk tomorrow", "it is", "> done"]) expect(head(text), text).toBeNull();
  });
  it("with only a day is one in a note without boxes", () => {
    expect(head("1/1/2027\n\nDetails")?.due).toBe("2027-01-01");
    expect(head("1/1/2027\n\n- [ ] a")).toBeNull();
    expect(head("due 1/1/2027, high priority\n\n- [ ] a")?.due).toBe("2027-01-01");
  });
  it("is read as it was written", () => {
    for (const status of ["todo", "doing", "done"] as const) {
      for (const priority of ["high", "medium", "low", null] as const) {
        for (const [due, time] of [["2027-01-01", "15:00"], ["2027-01-01", null], [null, null]] as const) {
          for (const remind of due ? [null, "0m", "10m", "1h10m", "1y3mo2d"] : [null]) {
          for (const repeat of due ? [null, "every 2 weeks on Monday, Friday", "every 3 days when done", "every month on the 31st"] : [null]) {
          // At its time is what it does anyway.
          const is = { status, priority, due, time, remind, repeat, finished: status === "done" ? "2026-12-28" : null, list: "New house", tags: ["a", "b/c"] };
          expect(head(writeHead(is)), writeHead(is)).toEqual({ ...is, remind: time && remind === "0m" ? null : remind, line: writeHead(is) });
          }
          }
        }
      }
    }
  });
});

describe("the note of a task that repeats", () => {
  it("says it in words, and has a day in any case", () => {
    expect(headOf("To do, every monday at 9am", now)).toMatchObject({ status: "todo", repeat: "every week on Monday", time: "09:00" });
    expect(headOf("every 3 days when done, high priority", now)).toMatchObject({ status: "todo", repeat: "every 3 days when done", due: "2026-12-29" });
    expect(headOf("To do, due 5/1/2027, every month", now)).toMatchObject({ due: "2027-01-05", repeat: "every month" });
    expect(headOf("Every day\n\n- [ ] a", now)).toBeNull();
    expect(withDetails("To do, every day", "a", now)).toBe("To do, 2026-12-29 every day\n\na\n");
  });
  it("is understood as fields, also with a word for the day", () => {
    const line = "!Priority:High, %Status:Todo, @Date:30/12/2027, @Time:12:00pm, ^Reminder:1h30m, ~List:Home";
    expect(headOf(line, now)).toEqual({ status: "todo", due: "2027-12-30", time: "12:00", priority: "high", remind: "1h30m", repeat: null, finished: null, list: "Home", tags: [], line });
    expect(headOf("!Priority:High,%Status:Todo,@Date:tomorrow", now)).toMatchObject({ due: "2026-12-30", priority: "high" });
    expect(headOf("%Status:Doing, @Date:, ^Reminder: #a", now)).toMatchObject({ status: "doing", due: null, tags: ["a"] });
    expect(headOf("%Status:Doing, call Omar", now)).toBeNull();
  });
  it("does not show the days on which it was done as text", () => {
    const days = "---\ndone: [2026-12-29]\n---\n";
    expect([hiddenDays(`${days}To do\n\nText`), hiddenDays("---\na: 1\n---\nTo do\n\nText")]).toEqual([days.length, 0]);
    expect([startOf(`${days}To do\n\nText`), startOf("Text")]).toEqual([days.length + 7, 0]);
  });
});

describe("changing the note of a task", () => {
  it("leaves the details and the properties alone", () => {
    const source = "---\na: 1\n---\n\nhigh priority 1/1/2027\n\nText\n";
    expect(changeHead(source, "Call", now, (task) => ({ task, status: "doing" }))).toBe("---\na: 1\n---\n\n!Priority:High, %Status:Doing, @Date:01/01/2027\n\nText\n");
    expect(changeHead(source, "Call", now, (task, status) => ({ task, status }))).toBe(source);
    expect(changeHead("Some text", "Call", now, (task, status) => ({ task, status }))).toBeNull();
  });
  it("replaces the details", () => {
    expect(withDetails("To do", "a\n")).toBe("To do\n\na\n");
    expect(withDetails("To do\n\na\n", "")).toBe("To do\n");
    expect(withDetails("due tomorrow", "a", now)).toBe("due 2026-12-30\n\na\n");
    expect(detailsOf("To do\n\na\n\nb\n")).toBe("a\n\nb");
  });
});

describe("a new note", () => {
  const task = (body: string) => ({ body, due: null, time: null, priority: null, remind: null });
  it("has the task as its name, and keeps what does not fit in there", () => {
    expect(noteFor(task("Call Omar #work"), "todo")).toEqual({ name: "Call Omar", text: "%Status:Todo #work\n" });
    expect(noteFor(task("Why? See [[A|this]]"), "todo", "more")).toEqual({ name: "Why See this", text: "%Status:Todo\n\nWhy? See [[A|this]]\n\nmore\n" });
    expect(nameFor("a/b: c")).toBe("a - b - c");
    expect(nameFor("..?")).toBe("Task");
    expect(nameFor("word ".repeat(50)).length).toBeLessThanOrEqual(100);
    expect(headFor({ ...task("a"), time: "10:00" }, "todo").time).toBeNull();
  });
});

it("writes down which day tomorrow is", () => {
  expect(pinDay("high priority, tomorrow at 5pm", now)).toBe("high priority, 2026-12-30 at 5pm");
  expect(pinDay("To do, on friday", now)).toBe("To do, on 2027-01-01");
  expect(pinDay("remind me at 5pm", now)).toBe("remind me 2026-12-29 at 5pm");
  for (const line of ["remind me at 3 pm 1/1/2027", "to do", "Buy milk tomorrow"]) expect(pinDay(line, now), line).toBeNull();
});
