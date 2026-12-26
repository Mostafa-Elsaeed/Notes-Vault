import { useEffect, useRef } from "react";

/** How far a finger has to pull, in pixels */
const FAR = 90;
/** From here on, the hint shows. */
const START = 16;
/** A finger that rests first selects text or picks up a card. */
const REST_MS = 450;
/** These have their own use for a finger. */
const BUSY = ".board, .tag-column-cards > .is-moving, input, select, textarea, .modal-container, .menu";

/** Whether nothing under the finger can scroll up any further. */
function isAtTop(target: Element) {
  for (let el: Element | null = target; el; el = el.parentElement) if (el.scrollTop > 0) return false;
  return true;
}

/**
 * Pulling the note down with a finger, from its top. `hint` is moved along with the finger; it gets the class is-ready
 * when letting go will do something. A pen writes, and never pulls.
 */
export function usePullDown(area: string, hint: React.RefObject<HTMLElement | null>, on: boolean, done: () => void) {
  const latest = useRef(done);
  useEffect(() => {
    latest.current = done;
  });

  useEffect(() => {
    if (!on) return;
    let start: { id: number; x: number; y: number; at: number } | null = null;
    let pulled = 0;

    const show = (distance: number) => {
      pulled = distance;
      const el = hint.current;
      if (!el) return;
      el.style.transform = distance > START ? `translate(-50%, ${Math.min(distance, FAR + 30) / 2}px)` : "";
      el.style.opacity = distance > START ? String(Math.min(1, distance / FAR)) : "";
      el.classList.toggle("is-ready", distance >= FAR);
    };
    const stop = () => {
      start = null;
      show(0);
    };

    const down = (e: TouchEvent) => {
      stop();
      const touch = e.touches[0];
      const target = e.target instanceof Element ? e.target : null;
      if (e.touches.length !== 1 || (touch as Touch & { touchType?: string }).touchType === "stylus") return;
      if (!target?.closest(area) || target.closest(BUSY) || !isAtTop(target)) return;
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, at: e.timeStamp };
    };
    // The browser of Android tells a pen from a finger only here. It comes before touchstart.
    let pen = false;
    const pointer = (e: PointerEvent) => {
      pen = e.pointerType === "pen";
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const touch = e.touches[0];
      const x = touch.clientX - start.x;
      const y = touch.clientY - start.y;
      const first = pulled === 0;
      // Used by something else, another finger came, or it goes elsewhere.
      if (pen || e.defaultPrevented || e.touches.length > 1 || touch.identifier !== start.id || Math.abs(x) > Math.max(24, y)) return stop();
      if (first && Math.hypot(x, y) > 8 && (y < 0 || e.timeStamp - start.at > REST_MS)) return stop();
      if (document.body.classList.contains("is-dragging-card") || window.getSelection()?.isCollapsed === false) return stop();
      show(Math.max(first && y <= 8 ? 0 : 1, y));
    };
    const up = () => {
      const far = start !== null && pulled >= FAR;
      stop();
      if (far) latest.current();
    };

    window.addEventListener("pointerdown", pointer, { capture: true, passive: true });
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", stop);
    return () => {
      window.removeEventListener("pointerdown", pointer, { capture: true });
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", stop);
    };
  }, [area, hint, on]);
}
