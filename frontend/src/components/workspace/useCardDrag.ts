import { useCallback, useEffect, useRef } from "react";

/** How long a finger or pen has to rest on a card before it can be moved: a shorter touch scrolls. */
const HOLD_MS = 300;
const MOUSE_STEP = 5;
const TOUCH_STEP = 10;
const EDGE = 48;
/** Beside a place, it still counts as on it: there are gaps between them. */
const NEAR = [0, -16, 16];

/**
 * Moves cards onto places marked with data-drop, with a mouse, a finger or a pen. (The browser's own drag and drop does
 * not work with a finger everywhere.) `drop` gets the card's id and the value of data-drop. A card with data-kind only goes
 * to places of the same kind, and may be a button itself.
 */
export function useCardDrag(drop: (id: string, target: string, at: { x: number; y: number; touch: boolean }) => void) {
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  return useCallback((e: React.PointerEvent<HTMLElement>, id: string) => {
    const card = e.currentTarget;
    const kind = card.dataset.kind;
    if (e.button !== 0 || !e.isPrimary || (!kind && (e.target as Element).closest("button, input, select, a"))) return;
    stop.current();
    const start = { x: e.clientX, y: e.clientY };
    let at = start;
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    let frame = 0;
    const sideways = card.closest<HTMLElement>('[data-scroll="x"]');
    const mouse = e.pointerType === "mouse";

    const begin = () => {
      const box = card.getBoundingClientRect();
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add("is-ghost");
      ghost.removeAttribute("data-item");
      Object.assign(ghost.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` });
      document.body.append(ghost);
      document.body.classList.add("is-dragging-card");
      card.classList.add("is-moving");
      scroll();
      show();
    };
    const show = () => {
      if (!ghost) return;
      ghost.style.transform = `translate(${at.x - start.x}px, ${at.y - start.y}px)`;
      const next = NEAR.map((by) => document.elementFromPoint(at.x + by, at.y)?.closest<HTMLElement>(kind ? `[data-drop][data-kind~="${kind}"]` : "[data-drop]")).find(Boolean) ?? null;
      if (next === over) return;
      over?.classList.remove("is-over");
      next?.classList.add("is-over");
      over = next;
    };
    /** Near the edge, what is behind it comes into view. */
    const scroll = () => {
      const under = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-scroll="y"]');
      // Sideways also when the card is held past the edge.
      for (const el of new Set([under, sideways])) {
        if (!el) continue;
        const box = el.getBoundingClientRect();
        const step = (near: number, far: number) => (near < EDGE ? Math.max(near - EDGE, -EDGE) / 4 : far < EDGE ? Math.min(EDGE - far, EDGE) / 4 : 0);
        if (el.dataset.scroll !== "y") el.scrollLeft += step(at.x - box.left, box.right - at.x);
        if (el.dataset.scroll !== "x") el.scrollTop += step(at.y - box.top, box.bottom - at.y);
      }
      show();
      frame = requestAnimationFrame(scroll);
    };

    const hold = mouse ? undefined : setTimeout(begin, HOLD_MS);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      at = { x: ev.clientX, y: ev.clientY };
      if (ghost) return;
      const far = Math.hypot(at.x - start.x, at.y - start.y);
      if (mouse && far > MOUSE_STEP) begin();
      else if (!mouse && far > TOUCH_STEP) end();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const target = ghost && over?.dataset.drop;
      if (ghost) {
        // The click that follows is not for the card.
        const swallow = (c: Event) => {
          c.stopPropagation();
          c.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
      }
      end();
      if (typeof target === "string") latest.current(id, target, { ...at, touch: !mouse });
    };
    const cancel = (ev: Event) => {
      if (!(ev instanceof KeyboardEvent)) return end();
      if (ev.key === "Escape") end();
    };
    // Once a card moves, the page must not.
    const still = (ev: Event) => ghost && ev.cancelable && ev.preventDefault();
    const noMenu = (ev: Event) => !mouse && ev.preventDefault();
    const end = () => {
      stop.current = () => {};
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      ghost?.remove();
      ghost = null;
      over?.classList.remove("is-over");
      card.classList.remove("is-moving");
      document.body.classList.remove("is-dragging-card");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("touchmove", still);
      window.removeEventListener("contextmenu", noMenu, { capture: true });
    };
    stop.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", cancel);
    window.addEventListener("touchmove", still, { passive: false });
    window.addEventListener("contextmenu", noMenu, { capture: true });
  }, []);
}
