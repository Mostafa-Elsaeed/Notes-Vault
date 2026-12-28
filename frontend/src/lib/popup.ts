// Where a list that pops up goes, and how the keyboard moves in it.

export interface Box {
  left: number;
  top: number;
  bottom: number;
  width: number;
}
interface Size {
  width: number;
  height: number;
}
export interface Place {
  left: number;
  top: number;
  width?: number;
  maxHeight: number;
  /** It is above what it belongs to. */
  up?: boolean;
}

const MARGIN = 8;
const GAP = 4;
const TALLEST = 380;

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

/** At the mouse or finger, moved as far as needed to be seen completely. */
export function placeAt(at: { x: number; y: number }, size: Size, view: Size): Place {
  return {
    left: between(MARGIN, at.x, view.width - size.width - MARGIN),
    top: between(MARGIN, at.y, view.height - size.height - MARGIN),
    maxHeight: view.height - 2 * MARGIN,
  };
}

/** Under a field, at least as wide as it is. Above it when there is more room, and it does not fit below. */
export function placeBy(field: Box, size: Size, view: Size): Place {
  const below = view.height - field.bottom - GAP - MARGIN;
  const above = field.top - GAP - MARGIN;
  const wanted = Math.min(size.height, TALLEST);
  const up = wanted > below && above > below;
  const maxHeight = Math.max(0, Math.min(TALLEST, up ? above : below));
  const width = Math.min(Math.max(field.width, size.width), view.width - 2 * MARGIN);
  return {
    left: between(MARGIN, field.left, view.width - width - MARGIN),
    top: up ? field.top - GAP - Math.min(wanted, maxHeight) : field.bottom + GAP,
    width,
    maxHeight,
    up,
  };
}

/** Next to a button at an edge of the screen, on the side with more room. */
export function placeBeside(button: Box, size: Size, view: Size): Place {
  const onLeft = button.left + button.width / 2 < view.width / 2;
  return {
    left: between(MARGIN, onLeft ? button.left + button.width + MARGIN : button.left - size.width - MARGIN, view.width - size.width - MARGIN),
    top: between(MARGIN, button.top, view.height - size.height - MARGIN),
    maxHeight: view.height - 2 * MARGIN,
  };
}

/** The line a key goes to, or null if the key does not move. Lines without a name, such as separators, are left out. */
export function moveTo(key: string, at: number, names: (string | undefined)[]): number | null {
  const lines = names.flatMap((name, i) => (name === undefined ? [] : [i]));
  if (lines.length === 0) return null;
  const now = lines.indexOf(at);
  if (key === "ArrowDown") return lines[(now + 1) % lines.length];
  if (key === "ArrowUp") return lines[now <= 0 ? lines.length - 1 : now - 1];
  if (key === "Home") return lines[0];
  if (key === "End") return lines[lines.length - 1];
  return null;
}

/** The next line that starts with what was typed. The same letter again goes on to the one after. */
export function findTyped(typed: string, at: number, names: (string | undefined)[]): number | null {
  const letters = typed.toLowerCase();
  const again = [...letters].every((l) => l === letters[0]);
  const wanted = again ? letters[0] : letters;
  const from = again ? at + 1 : Math.max(at, 0);
  for (let i = 0; i < names.length; i++) {
    const line = (from + i) % names.length;
    if (names[line]?.toLowerCase().startsWith(wanted)) return line;
  }
  return null;
}
