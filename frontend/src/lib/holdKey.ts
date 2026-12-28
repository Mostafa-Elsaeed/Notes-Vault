/** Long enough that Alt with another key never shows anything. */
export const HOLD_MS = 500;

/**
 * Tells when Alt is held down by itself, and when that ends: by letting go, another key, the mouse, or leaving the window.
 * Shift may be pressed as well, once it is shown. Returns how to stop listening.
 */
export function onHoldAlt(allowed: () => boolean, change: (held: boolean) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown = false;
  // Alt means something else while drawing or dragging.
  let pointers = 0;

  const end = () => {
    clearTimeout(timer);
    timer = undefined;
    if (shown) change((shown = false));
  };
  const down = (e: KeyboardEvent) => {
    if (e.key === "Alt" && e.repeat) {
      if (shown) e.preventDefault();
      return;
    }
    if (shown && e.key === "Shift") return;
    end();
    if (e.key !== "Alt" || e.ctrlKey || e.metaKey || e.shiftKey || pointers > 0) return;
    timer = setTimeout(() => {
      if (allowed()) change((shown = true));
    }, HOLD_MS);
  };
  const up = (e: KeyboardEvent) => {
    if (e.key !== "Alt") return;
    // Or browsers on Windows go to their menu.
    if (shown) e.preventDefault();
    end();
  };
  const press = () => {
    pointers++;
    end();
  };
  const release = () => (pointers = Math.max(0, pointers - 1));
  const leave = () => {
    pointers = 0;
    end();
  };

  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };
  window.addEventListener("keydown", down, options);
  window.addEventListener("keyup", up, options);
  window.addEventListener("pointerdown", press, options);
  window.addEventListener("pointerup", release, options);
  window.addEventListener("pointercancel", release, options);
  window.addEventListener("blur", (e) => e.target instanceof Element || leave(), options);
  return () => {
    stop.abort();
    clearTimeout(timer);
  };
}
