"use client";

import type { FingerMode } from "@/lib/board/fingers";
import { getSettings, updateSettings, useSettings } from "@/lib/settings";

export const INKS = {
  pen: { colors: ["#1e1e1e", "#1971c2", "#e03131", "#2f9e44", "#f08c00", "#9c36b5"], widths: [0.4, 0.8, 1.6], opacity: 100 },
  highlighter: { colors: ["#ffd43b", "#69db7c", "#74c0fc", "#faa2c1", "#ffa94d"], widths: [3, 5, 8], opacity: 40 },
};
const WIDTH_NAMES = ["Thin", "Medium", "Thick"];
export const FINGER_NAMES: Record<FingerMode, string> = {
  move: "Fingers move and zoom the page",
  ignore: "Ignore fingers completely",
  draw: "Fingers write, too",
};

const explained = new Set<string>();
/** Once for whiteboards and once for PDFs, until the page is closed. */
export function explainFingers(where: "board" | "pdf", notice: (text: string) => void) {
  if (explained.has(where)) return;
  explained.add(where);
  notice("Fingers move the page. To write with a finger, change it with the hand button.");
}

/** The widths and colors of the pen or highlighter, the same for whiteboards and PDFs. On narrow screens they open with a button. */
export function InkOptions({ tool, open, setOpen }: { tool: "pen" | "highlighter"; open: boolean; setOpen: (open: boolean) => void }) {
  const { board } = useSettings();
  const { color: chosen, width: chosenWidth } = board[tool];
  const { colors, widths } = INKS[tool];
  const setInk = (patch: Partial<{ color: string; width: number }>) => {
    const current = getSettings().board;
    updateSettings({ board: { ...current, [tool]: { ...current[tool], ...patch } } });
  };

  return (
    <>
      <button className="clickable-icon board-ink-button" aria-label="Width and color" title="Width and color" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span style={{ background: chosen, height: 8 + 6 * Math.max(0, widths.indexOf(chosenWidth)) }} />
      </button>
      <div className={`board-options is-ink${open ? " is-open" : ""}`}>
        {widths.map((width, i) => (
          <button
            key={width}
            className={`clickable-icon${chosenWidth === width ? " is-active" : ""}`}
            aria-label={WIDTH_NAMES[i]}
            title={WIDTH_NAMES[i]}
            aria-pressed={chosenWidth === width}
            onClick={() => setInk({ width })}
          >
            <span className="board-width" style={{ height: 2 + i * 3 }} />
          </button>
        ))}
        {colors.map((color) => (
          <button
            key={color}
            className={`board-color${chosen === color ? " is-active" : ""}`}
            aria-label={`Color ${color}`}
            aria-pressed={chosen === color}
            onClick={() => setInk({ color })}
          >
            <span style={{ background: color }} />
          </button>
        ))}
        <label className={`board-color${colors.includes(chosen) ? "" : " is-active"}`} title="Another color">
          <span className="board-any-color" />
          <input type="color" aria-label="Another color" value={chosen} onChange={(e) => setInk({ color: e.target.value })} />
        </label>
      </div>
    </>
  );
}
