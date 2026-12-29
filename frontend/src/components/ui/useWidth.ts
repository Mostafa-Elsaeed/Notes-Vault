import { useCallback, useEffect, useState } from "react";

/** The width of an element. Zero until it is on the screen. */
export function useWidth(): [ref: (el: HTMLElement | null) => void, width: number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  const ref = useCallback((next: HTMLElement | null) => {
    setEl(next);
    if (next) setWidth(next.clientWidth);
  }, []);
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [ref, width];
}
