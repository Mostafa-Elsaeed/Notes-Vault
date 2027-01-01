import { describe, expect, it } from "vitest";
import { advance, clockOf, type Focus, focusReminders, leftOf, longer, pause, resume, startTimer, stop } from "./timer";

const task = { path: "Tasks/Home/Paint.md", index: -1, text: "", title: "Paint" };
const at = (minutes: number) => minutes * 60_000;
const run = (rest = 5): Focus => ({ timer: startTimer("v", task, 25, rest, 0), worked: [] });
const minutesOf = (f: Focus) => f.worked.map((w) => w.minutes);

describe("the focus timer", () => {
  it("counts down", () => {
    expect([0, 1, 999, 60_000, 1_500_000].map((now) => clockOf(leftOf(run().timer!, now)))).toEqual(["25:00", "25:00", "25:00", "24:00", "0:00"]);
  });
  it("goes on with the break, and is over after it", () => {
    const start = run();
    expect(advance(start, at(24))).toBe(start);
    const rests = advance(start, at(25));
    expect(rests.timer).toMatchObject({ phase: "break", endsAt: at(30) });
    expect(minutesOf(rests)).toEqual([25]);
    const over = advance(rests, at(30));
    expect(over.timer?.phase).toBe("over");
    expect(minutesOf(over)).toEqual([25]);
    expect(advance(over, at(99))).toBe(over);
  });
  it("counts the time once when the device was asleep through all of it", () => {
    const over = advance(run(), at(600));
    expect(over.timer?.phase).toBe("over");
    expect(minutesOf(over)).toEqual([25]);
  });
  it("can do without a break", () => {
    const over = advance(run(0), at(25));
    expect([over.timer?.phase, minutesOf(over)]).toEqual(["over", [25]]);
  });
  it("stands still while it is paused", () => {
    const paused = pause(run().timer!, at(10));
    const still: Focus = { timer: paused, worked: [] };
    expect(advance(still, at(500))).toBe(still);
    expect(minutesOf(stop(still, at(500)))).toEqual([10]);
    expect(resume(paused, at(100))).toMatchObject({ endsAt: at(115), left: null });
  });
  it("can get longer, also while it is paused", () => {
    const more = { timer: longer(run().timer!, 5), worked: [] };
    expect(minutesOf(advance(more, at(30)))).toEqual([30]);
    expect(minutesOf(stop({ timer: longer(pause(run().timer!, at(10)), 5), worked: [] }, at(50)))).toEqual([10]);
  });
  it("counts what was worked until it is stopped, and not the break", () => {
    expect(minutesOf(stop(run(), at(12.4)))).toEqual([12]);
    expect(minutesOf(stop(run(), 5000))).toEqual([]);
    expect(minutesOf(stop(advance(run(), at(27)), at(27)))).toEqual([25]);
    expect(stop(run(), 5000, true).worked).toMatchObject([{ minutes: 0, isDone: true }]);
  });
});

it("reminds of the break and of its end, but only while it runs in this vault", () => {
  const timer = run().timer!;
  expect(focusReminders(timer, "v")).toEqual([
    { at: at(25), title: "Time for a break: Paint", path: task.path, feature: "focus" },
    { at: at(30), title: "The break is over: Paint", path: task.path, feature: "focus" },
  ]);
  expect(focusReminders(advance(run(), at(26)).timer, "v")).toMatchObject([{ at: at(30) }]);
  expect(focusReminders(run(0).timer, "v")).toMatchObject([{ title: "Time is up: Paint" }]);
  for (const none of [pause(timer, 1), { ...timer, phase: "over" as const }, null]) expect(focusReminders(none, "v")).toEqual([]);
  expect(focusReminders(timer, "other")).toEqual([]);
});
