import { describe, expect, it } from "vitest";
import { addDescribed, describeAgain, isDescribed } from "./description";
import { ListKeeper } from "./keeper";
import { parseQuick } from "./quick";
import { vaultOf } from "./testVault";
import type { NewTask } from "./vault";

const now = new Date(2026, 11, 31, 10, 0);
const task = (text: string): NewTask => {
  const { title, due, time, remind, repeat, priority } = parseQuick(text, now);
  return { body: title, due, time, remind, repeat, priority, finished: null };
};
const start = () => {
  const notes: Record<string, string> = {};
  return { notes, where: vaultOf(notes) as Parameters<typeof addDescribed>[0] };
};
const PLAYING = "“Playing” on Thursday, December 31, 2026 at 9:00 PM. Reminds you 15 minutes before: on Thursday, December 31, 2026 at 8:45 PM. Low priority.";

describe("the sentence in the description of a task", () => {
  it("is in the file of a new one, with the day written out", async () => {
    const { notes, where } = start();
    await addDescribed(where, "Inbox", task("Playing @today :9:00pm !low ^15m"), "Bring the ball.");
    expect(notes["Tasks/Inbox/Playing.md"].split("\n").slice(1).join("\n")).toBe(`\n${PLAYING}\n\nBring the ball.\n`);
  });
  it("follows the task, and leaves the rest", async () => {
    const { notes, where } = start();
    const path = await addDescribed(where, "Home", task("Playing @today @9pm !low ^15m #fun"), "Bring the ball.");
    notes[path] = notes[path].replace("9:00pm", "8:00pm").replace("!Priority:Low, ", "");
    await new ListKeeper(where).run();
    expect(notes[path]).toContain("at 8:00 PM. Reminds you 15 minutes before: on Thursday, December 31, 2026 at 7:45 PM. In the list “Home”, with #fun.\n\nBring the ball.\n");
    const before = notes[path];
    await new ListKeeper(where).run();
    expect(notes[path]).toBe(before);
  });
  it("gets the new name, and keeps signs that a file name cannot have", () => {
    const source = `%Status:Todo, @Date:31/12/2026, @Time:9:00pm, ^Reminder:15m, !Priority:Low\n\n${PLAYING}\n`;
    expect(describeAgain(source, "Football", "Inbox", now)).toContain("“Football” on");
    const signs = source.replace("“Playing”", "“Who? Me”");
    expect(describeAgain(signs, "Who Me", "Inbox", now)).toContain("“Who? Me” on");
  });
  it("is left alone when somebody wrote it anew, or deleted it", () => {
    for (const text of [`${PLAYING} Bring the ball.`, "Playing is fun.", ""]) {
      const source = `%Status:Todo, @Date:01/01/2027\n\n${text}\n`;
      expect([isDescribed(source), describeAgain(source, "Football", "Inbox", now)]).toEqual([false, source]);
    }
  });
  it("of a habit does not change each time it is done", async () => {
    const { notes, where } = start();
    const path = await addDescribed(where, ":Sport", task("Swim @today @11am *2d ^10m"));
    expect(notes[path]).toContain("“Swim” every 2 days at 11:00 AM. Reminds you 10 minutes before. In the routine “Sport”.");
    expect(isDescribed(notes[path])).toBe(true);
  });
  it("is known again for every kind of task", async () => {
    for (const text of ["Read", "Read *daily", "Read *30m @9pm ^5m", "Read @tomorrow ^every:10m @9pm", "Read @30/1/2027 ^1d", "Dr. No “live” @today !high #a #b/c", "Pay *monthly when done"]) {
      const { notes, where } = start();
      const path = await addDescribed(where, "Home", task(text));
      expect([text, isDescribed(notes[path])]).toEqual([text, true]);
    }
  });
});

it("a colon between the day and the time is not part of the name", () => {
  for (const text of ["Playing @today :9:00pm", "Playing @today:9:00pm", "Playing @today : 9:00pm"]) expect(parseQuick(text, now)).toMatchObject({ title: "Playing", time: "21:00" });
  expect(parseQuick("Playing: chess 9pm", now).title).toBe("Playing: chess");
});
