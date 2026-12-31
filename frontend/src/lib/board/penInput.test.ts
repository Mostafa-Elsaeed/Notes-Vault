import { beforeEach, describe, expect, it } from "vitest";
import { FingerGestures, type FingerMode, type View } from "./fingers";
import { type DrawingSurface, PenInput } from "./penInput";

type Listener = (e: PointerEvent) => void;
let log: string[];
let view: View;
let fingers: FingerMode;
let inking: boolean;
let send: (name: string, id: number, type: string, x: number, time: number) => boolean;

beforeEach(() => {
  log = [];
  view = { x: 0, y: 0, zoom: 1 };
  fingers = "move";
  inking = true;
  const listeners = new Map<string, Listener>();
  const area = {
    addEventListener: (name: string, fn: Listener) => listeners.set(name, fn),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  } as unknown as HTMLElement;
  const surface: DrawingSurface = {
    fingers: () => fingers,
    owns: () => true,
    isInking: () => inking,
    canBegin: (e) => e.button === 0,
    begin: () => !!log.push("begin"),
    extend: (parts) => log.push(`extend ${parts.length}`),
    finish: () => log.push("finish"),
    drop: () => log.push("drop"),
    capture: () => {},
    fingersLifted: () => log.push("lifted"),
    onlyFingers: () => log.push("only fingers"),
  };
  new PenInput(area, new FingerGestures(() => view, (v) => (view = v)), surface).start();
  send = (name, id, type, x, time) => {
    let held = false;
    listeners.get(name)!({ type: name, pointerId: id, pointerType: type, clientX: x, clientY: 0, width: 1, height: 1, timeStamp: time, button: 0, cancelable: true, stopPropagation: () => (held = true), preventDefault: () => {} } as unknown as PointerEvent);
    return held;
  };
});

describe("what comes down on something to write on", () => {
  it("draws with the pen, also when the system takes it away", () => {
    send("pointerdown", 1, "pen", 0, 0);
    send("pointermove", 1, "pen", 5, 10);
    send("pointercancel", 1, "pen", 5, 20);
    expect(log).toEqual(["begin", "extend 1", "finish"]);
  });

  it("moves the page with a finger", () => {
    send("pointerdown", 1, "touch", 0, 0);
    send("pointermove", 1, "touch", 20, 10);
    send("pointermove", 1, "touch", 50, 20);
    send("pointerup", 1, "touch", 50, 30);
    expect(view.x).toBe(30);
    expect(log).toEqual(["lifted", "only fingers"]);
  });

  it("leaves the hand out while the pen writes", () => {
    for (const mode of ["move", "ignore", "draw"] as const) {
      fingers = mode;
      log = [];
      send("pointerdown", 1, "pen", 0, 0);
      send("pointerdown", 2, "touch", 0, 1);
      send("pointermove", 2, "touch", 90, 2);
      send("pointerup", 2, "touch", 90, 3);
      send("pointerup", 1, "pen", 0, 4);
      expect(view.x).toBe(0);
      expect(log).toEqual(["begin", "lifted", "finish"]);
    }
  });

  it("makes a zoom of a line when a second finger comes", () => {
    fingers = "draw";
    send("pointerdown", 1, "touch", 0, 0);
    send("pointermove", 1, "touch", 10, 5);
    send("pointerdown", 2, "touch", 110, 10);
    send("pointermove", 2, "touch", 130, 20);
    send("pointermove", 2, "touch", 250, 30);
    expect(view.zoom).toBe(2);
    send("pointerup", 1, "touch", 10, 40);
    send("pointerup", 2, "touch", 250, 50);
    send("pointerdown", 3, "touch", 0, 60);
    expect(log).toEqual(["begin", "extend 1", "drop", "lifted", "begin"]);
  });

  it("leaves other tools alone", () => {
    inking = false;
    fingers = "draw";
    expect([send("pointerdown", 1, "touch", 0, 0), send("pointerdown", 2, "pen", 0, 0)]).toEqual([false, false]);
    expect(log).toEqual([]);
  });
});
