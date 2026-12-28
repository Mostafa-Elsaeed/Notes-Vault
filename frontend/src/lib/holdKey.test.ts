// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MS, onHoldAlt } from "./holdKey";

describe("holding Alt", () => {
  let seen: boolean[];
  let allowed: boolean;
  let stop: () => void;
  const key = (type: "keydown" | "keyup", name: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent(type, { key: name, cancelable: true, bubbles: true, ...init });
    document.body.dispatchEvent(e);
    return e;
  };
  const wait = () => vi.advanceTimersByTime(HOLD_MS + 10);

  beforeEach(() => {
    vi.useFakeTimers();
    seen = [];
    allowed = true;
    stop = onHoldAlt(() => allowed, (held) => seen.push(held));
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it("shows after a moment, until Alt is let go", () => {
    key("keydown", "Alt");
    expect(seen).toEqual([]);
    wait();
    expect(seen).toEqual([true]);
    expect(key("keydown", "Alt", { repeat: true }).defaultPrevented).toBe(true);
    expect(key("keyup", "Alt").defaultPrevented).toBe(true);
    expect(seen).toEqual([true, false]);
  });

  it("leaves a short press alone", () => {
    key("keydown", "Alt");
    expect(key("keyup", "Alt").defaultPrevented).toBe(false);
    wait();
    expect(seen).toEqual([]);
  });

  it("does not come up with another key, and goes away with one", () => {
    key("keydown", "Alt");
    key("keydown", "w", { altKey: true });
    key("keydown", "Alt", { repeat: true });
    wait();
    expect(seen).toEqual([]);
    key("keyup", "Alt");
    key("keydown", "Alt");
    wait();
    key("keydown", "Shift", { altKey: true });
    expect(seen).toEqual([true]);
    key("keydown", "w", { altKey: true });
    wait();
    expect(seen).toEqual([true, false]);
  });

  it("stays away while the mouse is pressed, with Ctrl, and where it is not allowed", () => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    key("keydown", "Alt");
    wait();
    document.body.dispatchEvent(new Event("pointerup", { bubbles: true }));
    key("keydown", "Alt", { ctrlKey: true });
    wait();
    allowed = false;
    key("keydown", "Alt");
    wait();
    expect(seen).toEqual([]);
  });

  it("ends when the window is left, as with Alt + Tab", () => {
    key("keydown", "Alt");
    wait();
    window.dispatchEvent(new Event("blur"));
    expect(seen).toEqual([true, false]);
  });
});
