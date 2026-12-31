import { describe, expect, it } from "vitest";
import { parseQuick, taskLines } from "./quick";

// A Monday, in the middle of the day.
const now = new Date(2026, 11, 28, 12, 0);
const read = (text: string) => parseQuick(text, now);
const day = (text: string) => read(text).due;

describe("a task as it is typed", () => {
  it("has everything in one line", () => {
    expect(read("Call Omar tomorrow at 5pm !high #work ~Clients")).toMatchObject({ title: "Call Omar #work", due: "2026-12-29", time: "17:00", priority: "high", list: "Clients" });
    expect(read('Paint ~"New house" !2')).toMatchObject({ title: "Paint", list: "New house", priority: "medium", due: null });
  });

  it("knows days", () => {
    expect([day("a today"), day("a day after tomorrow"), day("a in 3 days"), day("a in two weeks"), day("a next month")]).toEqual(["2026-12-28", "2026-12-30", "2026-12-31", "2027-01-11", "2027-01-28"]);
    expect([day("a friday"), day("a on fri"), day("a next friday"), day("a monday"), day("a next sunday")]).toEqual(["2027-01-01", "2027-01-01", "2027-01-08", "2027-01-04", "2027-01-10"]);
    expect([day("a 5 jan"), day("a 30 December"), day("a March 3rd, 2028"), day("a 2027-02-03")]).toEqual(["2027-01-05", "2026-12-30", "2028-03-03", "2027-02-03"]);
    expect([day("a 31 feb"), day("a")]).toEqual([null, null]);
  });

  it("knows times, for the next time it is that late", () => {
    expect(read("a 17:30")).toMatchObject({ time: "17:30", due: "2026-12-28" });
    expect(read("a 9 am")).toMatchObject({ time: "09:00", due: "2026-12-29" });
    expect(read("a 12am friday")).toMatchObject({ time: "00:00", due: "2027-01-01" });
  });

  it("leaves words alone that only look like a day", () => {
    for (const text of ["Buy sun cream", "Read today's news", "See https://a.b/2026-12-30/tomorrow", "Pay 5 people", "May call"]) expect(read(text)).toMatchObject({ title: text, due: null, time: null });
    expect(parseQuick("Watch Tomorrow", now, { skipDate: true })).toMatchObject({ title: "Watch Tomorrow", due: null });
  });

  it("takes the @ away from a day or a time", () => {
    expect(read("Call Omar @tomorrow @5pm")).toMatchObject({ title: "Call Omar", due: "2026-12-29", time: "17:00" });
    expect(read("a @fri 09:30")).toMatchObject({ title: "a", due: "2027-01-01", time: "09:30" });
    expect(read("mail a@today.com @home")).toMatchObject({ title: "mail a@today.com @home" });
  });

  it("knows how long before to remind", () => {
    expect(read("Call Omar tomorrow 5pm ^10m")).toMatchObject({ title: "Call Omar", time: "17:00", remind: "10m" });
    expect(read("a friday ^1d !high")).toMatchObject({ title: "a", remind: "1d", priority: "high" });
    expect(read("a today, remind me 2 hours before")).toMatchObject({ remind: "2h" });
    for (const text of ["2^10", "a ^b"]) expect(read(text)).toMatchObject({ title: text, remind: null });
  });

  it("reads numbers with the day first", () => {
    expect([day("a 1/2/2027"), day("a 1/13/2027"), day("a 31.12.2027"), day("a @5/1"), day("a 40/1/2027")]).toEqual(["2027-02-01", "2027-01-13", "2027-12-31", "2027-01-05", null]);
    expect(read("1/2 cup of milk")).toMatchObject({ title: "1/2 cup of milk", due: null });
  });

  it("says where it understood something", () => {
    const text = "See https://a.b/c @tomorrow at 5pm !high ~Home #work";
    expect(read(text).marks.map((m) => [m.kind, text.slice(m.from, m.to)])).toEqual([
      ["day", "@tomorrow"],
      ["time", "at 5pm"],
      ["priority", "!high"],
      ["list", "~Home"],
      ["tag", "#work"],
    ]);
  });
});

it("makes a task of each pasted line", () => {
  expect(taskLines("- [ ] one\r\n\n 2. two\n* three\nfour")).toEqual(["one", "two", "three", "four"]);
});

it("takes hours and minutes together for a reminder", () => {
  const remind = (text: string) => parseQuick(text).remind;
  expect(["^15m", "^1h10m", "^1h 10m", "^1h30", "^1d2h", "^20 min", "^5", "^1mo2d3h20m", "^1y3mo2d^10m"].map((r) => remind(`a 5pm ${r}`))).toEqual(["15m", "1h10m", "1h10m", "1h30m", "1d2h", "20m", "5m", "1mo2d3h20m", "1y3mo2d10m"]);
  expect(remind("a 5pm, remind me 1 hour and 10 minutes before")).toBe("1h10m");
  expect(parseQuick("a 5pm ^1h10m").title).toBe("a");
  expect(["^1x", "^h", "x^2h"].map((r) => remind(`a 5pm ${r}`))).toEqual([null, null, null]);
});

describe("a task as it is said", () => {
  const at = new Date(2026, 11, 28, 12, 0);
  const lists = ["Inbox", "🏠 Home", "New house"];
  const said = (text: string) => parseQuick(text, at, { lists });

  it("has its day, time, reminder, priority and list", () => {
    const task = { title: "Call my wife", due: "2026-12-28", time: "18:00", remind: "20m", priority: "high", list: "🏠 Home" };
    expect(said("Call my wife today on 6pm and remind me 20 min before and this is high priority and in home list")).toMatchObject(task);
    expect(said("Call my wife today 6pm, remind me 20 minutes before, high priority, in the Home list")).toMatchObject(task);
  });

  it("is in a list only when there is one with that name", () => {
    expect(said("Put Omar in the guest list")).toMatchObject({ title: "Put Omar in the guest list", list: null });
    expect(said("Clean in new house list")).toMatchObject({ title: "Clean", list: "New house" });
  });
});

describe("a task that repeats", () => {
  const now = new Date(2026, 11, 29, 12, 0); // a Tuesday
  const read = (text: string) => {
    const { title, due, time, repeat } = parseQuick(text, now);
    return [title, due, time, repeat];
  };
  it("is understood as it is said, and starts on the first such day", () => {
    expect(read("Clean every friday at 5pm")).toEqual(["Clean", "2027-01-01", "17:00", "every week on Friday"]);
    expect(read("Water the plants @every 3 days when done")).toEqual(["Water the plants", "2026-12-29", null, "every 3 days when done"]);
    expect(read("Pills every day 9am")).toEqual(["Pills", "2026-12-30", "09:00", "every day"]);
    expect(read("Rent every month on the 1st")).toEqual(["Rent", "2027-01-01", null, "every month on the 1st"]);
    expect(read("Gym every 2 weeks starting tomorrow")).toEqual(["Gym", "2026-12-30", null, "every 2 weeks"]);
  });
  it("is not found in other words", () => {
    for (const text of ["Call every client", "Read every day's news", "every everyday thing"]) expect(read(text), text).toEqual([text, null, null, null]);
    expect(parseQuick("Clean every day", now, { symbolsOnly: true }).repeat).toBeNull();
    expect(parseQuick("Clean @every day", now, { symbolsOnly: true })).toMatchObject({ title: "Clean", repeat: "every day", due: "2026-12-29" });
  });
});

it("a colon between the day and the time is not part of the name", () => {
  for (const text of ["Playing @today :9:00pm", "Playing @today:9:00pm", "Playing @today : 9:00pm"]) expect(parseQuick(text, now)).toMatchObject({ title: "Playing", time: "21:00" });
  expect(parseQuick("Playing: chess 9pm", now).title).toBe("Playing: chess");
});
