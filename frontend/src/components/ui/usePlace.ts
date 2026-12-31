// Where something that pops up is, and when it goes away again. For lists (Popup.tsx) and for all else (Popover.tsx).

import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { type Place, placeAt, placeBy } from "@/lib/popup";

/** A point, or the field it belongs to. */
export type At = { x: number; y: number } | HTMLElement;

/** Below the field, but starting where the other one is. */
function boxOf(field: HTMLElement, near?: HTMLElement | null) {
  const { left, top, bottom, width } = field.getBoundingClientRect();
  return near ? { left: near.getBoundingClientRect().left, top, bottom, width: 0 } : { left, top, bottom, width };
}

/** As large as it wants to be, and not as it was made the last time. */
function sizeOf(el: HTMLElement) {
  const { left, width, maxWidth } = el.style;
  Object.assign(el.style, { left: "0", width: "", maxWidth: "" });
  // The browser rounds the width: without one more, the longest line could wrap.
  const size = { width: el.offsetWidth + 1, height: el.scrollHeight + el.offsetHeight - el.clientHeight };
  Object.assign(el.style, { left, width, maxWidth });
  return size;
}

interface Options {
  /** What it starts at, when that is not the left edge of the field. */
  near?: HTMLElement | null;
  /** On a phone it has its place at the bottom. */
  isOff: boolean;
  /** When this changes, its size does, too. */
  content?: unknown;
}

/** Null until it was measured. */
export function usePlace(box: RefObject<HTMLElement | null>, at: At, { near, isOff, content }: Options): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  const field = at instanceof HTMLElement ? at : null;
  const { x, y } = at instanceof HTMLElement ? { x: 0, y: 0 } : at;
  useLayoutEffect(() => {
    if (isOff) return;
    const update = () => {
      const el = box.current;
      if (!el) return;
      // The keyboard on the screen takes its part away.
      const view = { width: window.innerWidth, height: Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity) };
      const size = sizeOf(el);
      setPlace(field ? placeBy(boxOf(field, near), size, view) : placeAt({ x, y }, size, view));
    };
    update();
    const onScroll = (e: Event) => field && !box.current?.contains(e.target as Node) && update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("scroll", onScroll, { capture: true });
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [box, isOff, field, near, x, y, content]);
  return place;
}

export const styleOf = (place: Place | null): CSSProperties =>
  place ? { left: place.left, top: place.top, width: place.width, maxWidth: place.width, maxHeight: place.maxHeight } : { left: 0, top: 0, visibility: "hidden" };

/** A press beside it, or another window. */
export function useLeave(box: RefObject<HTMLElement | null>, field: HTMLElement | null, onClose: () => void) {
  useEffect(() => {
    const onPress = (e: Event) => {
      const target = e.target as Element;
      if (box.current?.contains(target) || field?.contains(target)) return;
      // The first press beside it only closes it, and not the window behind it as well.
      if (target.closest(".modal-bg, .popup-backdrop")) e.stopPropagation();
      onClose();
    };
    const onBlur = (e: Event) => e.target === window && onClose();
    window.addEventListener("mousedown", onPress, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onPress, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [box, field, onClose]);
}
