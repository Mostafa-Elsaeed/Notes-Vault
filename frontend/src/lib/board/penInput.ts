// Which pointer does what on something to write on: the pen draws, fingers move the page or draw, and the writing hand
// is left out. Whiteboards and PDFs differ in what they draw, and say so as a DrawingSurface.

import { FingerGestures, type FingerMode } from "./fingers";

export interface DrawingSurface {
  fingers: () => FingerMode;
  /** Whether a pointer that comes down here is for the surface at all. */
  owns: (e: PointerEvent) => boolean;
  /** Whether the chosen tool draws. The others are not handled here, except for fingers that move the page. */
  isInking: () => boolean;
  /** Whether this button, with the keys that are held, starts a line. */
  canBegin: (e: PointerEvent) => boolean;
  /** Starts to draw; false when there is nothing to draw here. */
  begin: (e: PointerEvent) => boolean;
  /** All positions since the last time, and the event they came with. */
  extend: (parts: PointerEvent[], e: PointerEvent) => void;
  finish: () => void;
  /** Forgets what is being drawn: it was the first finger of a zoom. */
  drop: () => void;
  /** So that the pointer goes on reporting when it leaves the surface. */
  capture: (e: PointerEvent, role: Role) => void;
  /** A finger starts to move the page. */
  fingerDown?: () => void;
  /** The last finger was lifted, not taken away by the system. */
  fingersLifted?: () => void;
  /** Fingers moved the page, and no pen was seen yet: perhaps the user wants to write with them. */
  onlyFingers?: () => void;
  /** Moves of a pointer that is not down here. */
  hover?: (e: PointerEvent) => void;
}

type Role = "ink" | "finger";

/** Nobody else gets this event. */
export function hold(e: Event) {
  e.stopPropagation();
  if (e.cancelable) e.preventDefault();
}

const LISTEN = { capture: true, passive: false };

/** Before anything inside the area. Returns what ends it. */
export function listenFirst(area: HTMLElement, listeners: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void }): () => void {
  const all = Object.entries(listeners) as [string, EventListener][];
  for (const [name, fn] of all) area.addEventListener(name, fn, LISTEN);
  return () => {
    for (const [name, fn] of all) area.removeEventListener(name, fn, LISTEN);
  };
}

/** As many pixels as the screen has, whenever the size changes. Returns what ends it. */
export function keepSharp(canvas: HTMLCanvasElement, paint: () => void): () => void {
  const observer = new ResizeObserver(() => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    paint();
  });
  observer.observe(canvas);
  return () => observer.disconnect();
}

export class PenInput {
  private readonly roles = new Map<number, Role>();
  /** The pointer that draws, and where it was last. */
  private ink: { id: number; type: string; x: number; y: number } | null = null;
  private penSeen = false;
  /** What came down last: a pen, a finger or a mouse. */
  lastType = "";

  constructor(
    private readonly area: HTMLElement,
    private readonly gestures: FingerGestures,
    private readonly surface: DrawingSurface,
  ) {}

  /** Returns what ends it. */
  start(): () => void {
    return listenFirst(this.area, { pointerdown: this.down, pointermove: this.move, pointerup: this.up, pointercancel: this.up });
  }

  private readonly down = (e: PointerEvent) => {
    const { surface, gestures } = this;
    if (!surface.owns(e)) return;
    this.lastType = e.pointerType;
    if (e.pointerType === "pen") {
      this.penSeen = true;
      gestures.penStarts(e.timeStamp);
    }
    if (e.pointerType === "touch" && this.isForThePage()) {
      hold(e);
      return this.addFinger(e);
    }
    if (!surface.isInking() || !surface.canBegin(e)) return;
    if (this.ink) return hold(e);
    if (!surface.begin(e)) return;
    hold(e);
    this.ink = { id: e.pointerId, type: e.pointerType, ...this.at(e) };
    this.roles.set(e.pointerId, "ink");
    surface.capture(e, "ink");
  };

  /** A finger that moves or zooms, or does nothing, but never draws. */
  private isForThePage() {
    if (this.surface.fingers() !== "draw") return true;
    return this.surface.isInking() && (this.ink !== null || this.hasFingers());
  }

  private addFinger(e: PointerEvent) {
    const { surface, gestures, ink } = this;
    this.roles.set(e.pointerId, "finger");
    surface.capture(e, "finger");
    surface.fingerDown?.();
    if (surface.fingers() === "ignore") return;
    if (surface.fingers() === "draw" && ink) {
      // While the pen writes, it is the hand.
      if (ink.type !== "touch") return;
      // A second finger: this is a zoom, not a line.
      this.ink = null;
      surface.drop();
      this.roles.set(ink.id, "finger");
      gestures.down({ id: ink.id, x: ink.x, y: ink.y, size: 0, time: e.timeStamp });
    }
    gestures.down(this.touch(e));
  }

  private readonly move = (e: PointerEvent) => {
    const role = this.roles.get(e.pointerId);
    if (!role) return this.surface.hover?.(e);
    hold(e);
    if (role === "finger") return this.gestures.move(this.touch(e));
    if (this.ink?.id !== e.pointerId) return;
    Object.assign(this.ink, this.at(e));
    const parts = e.getCoalescedEvents?.() ?? [];
    this.surface.extend(parts.length ? parts : [e], e);
  };

  private readonly up = (e: PointerEvent) => {
    const { surface, gestures } = this;
    if (e.pointerType === "pen") gestures.penEnds(e.timeStamp);
    const role = this.roles.get(e.pointerId);
    if (!role) return;
    hold(e);
    this.roles.delete(e.pointerId);
    if (role === "ink") {
      // Also when the system takes the pen away: what is written stays.
      if (this.ink?.id === e.pointerId) {
        this.ink = null;
        surface.finish();
      }
      return;
    }
    if (e.type === "pointercancel") gestures.cancel();
    else {
      gestures.up(e.pointerId, e.timeStamp);
      if (!this.hasFingers()) surface.fingersLifted?.();
    }
    if (!this.penSeen && surface.fingers() === "move") surface.onlyFingers?.();
  };

  private hasFingers() {
    return [...this.roles.values()].includes("finger");
  }
  private at(e: PointerEvent) {
    const { left, top } = this.area.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top };
  }
  private touch(e: PointerEvent) {
    return { id: e.pointerId, ...this.at(e), size: Math.max(e.width, e.height), time: e.timeStamp };
  }
}
