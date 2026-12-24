/** What fingers do on a whiteboard. The pen always writes. */
export type FingerMode = "move" | "ignore" | "draw";

/** Like Excalidraw's scroll and zoom: a point p of the board is shown at (p + scroll) * zoom. */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export interface Touch {
  id: number;
  /** Position inside the board's area, in CSS pixels. */
  x: number;
  y: number;
  /** The larger side of the contact area, in CSS pixels; 0 or 1 when the device does not say. */
  size: number;
  /** Milliseconds */
  time: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
/** A fingertip is some 20 to 40 pixels wide. */
const PALM_SIZE = 56;
/** The hand is still on the glass between two strokes. */
const PEN_REST = 500;
/** A hand often lands shortly before its pen does. */
const HAND_BEFORE_PEN = 700;
const MOVE_START = 8;
const TAP_TIME = 250;

interface Finger {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

/**
 * Moves and zooms the board with fingers, and keeps the writing hand out of it: touches are ignored while the pen is
 * down, shortly after, and when they are as large as a palm. What a palm moved just before the pen came is undone.
 */
export class FingerGestures {
  private fingers = new Map<number, Finger>();
  private penDown = false;
  private penTime = -Infinity;
  private moving = false;
  private startTime = 0;
  private startView: View | null = null;
  private most = 0;
  private base: { view: View; x: number; y: number; distance: number } | null = null;

  constructor(
    private getView: () => View,
    private setView: (view: View) => void,
    private onTap: (fingers: number) => void = () => {},
  ) {}

  down(touch: Touch) {
    if (this.penDown || touch.time - this.penTime < PEN_REST) return;
    if (touch.size > PALM_SIZE) return this.cancel();
    if (this.fingers.size === 0) {
      this.startTime = touch.time;
      this.startView = this.getView();
      this.moving = false;
      this.most = 0;
    }
    // More than two are a hand, not a gesture.
    if (this.fingers.size === 2) return this.cancel();
    this.fingers.set(touch.id, { x: touch.x, y: touch.y, startX: touch.x, startY: touch.y });
    this.most = Math.max(this.most, this.fingers.size);
    this.rebase();
  }

  move(touch: Touch) {
    const finger = this.fingers.get(touch.id);
    if (!finger) return;
    // Palms grow as they settle.
    if (touch.size > PALM_SIZE) return this.cancel(touch.time);
    finger.x = touch.x;
    finger.y = touch.y;
    if (!this.moving) {
      if (Math.hypot(touch.x - finger.startX, touch.y - finger.startY) < MOVE_START) return;
      this.moving = true;
      this.rebase();
      return;
    }
    const { view, x, y, distance } = this.base!;
    const now = this.measure();
    const zoom = distance && now.distance ? clamp(view.zoom * (now.distance / distance)) : view.zoom;
    // The point of the board that was between the fingers stays there.
    this.setView({ x: now.x / zoom - (x / view.zoom - view.x), y: now.y / zoom - (y / view.zoom - view.y), zoom });
  }

  up(id: number, time: number) {
    if (!this.fingers.delete(id)) return;
    if (this.fingers.size > 0) return this.rebase();
    if (!this.moving && time - this.startTime < TAP_TIME) this.onTap(this.most);
  }

  penStarts(time: number) {
    this.penDown = true;
    this.cancel(time);
  }

  penEnds(time: number) {
    this.penDown = false;
    this.penTime = time;
  }

  /** Forgets all fingers until they are lifted. With a time: also undoes what they did, if they have just come. */
  cancel(time?: number) {
    if (time !== undefined && this.fingers.size && this.moving && this.startView && time - this.startTime < HAND_BEFORE_PEN) {
      this.setView(this.startView);
    }
    this.fingers.clear();
  }

  private measure() {
    const [a, b] = [...this.fingers.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, distance: 0 };
  }

  private rebase() {
    this.base = { view: this.getView(), ...this.measure() };
  }
}

const clamp = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
