"use client";

// Notes as tiles, with the keyboard, in the manner of the window manager Hyprland. The layout itself is in lib/tiles.ts.
// Alt is the key for it: systems keep the Windows and Command keys for themselves.

import { Columns2, Maximize2 } from "lucide-react";
import { useEffect } from "react";
import { isOn, useFeature } from "@/lib/features";
import { editorViews } from "@/lib/plugins/editors";
import { addTile, arrange, closeTab, DESKS, type Direction, evenOut, goToDesk, grow, type Leaf, neighbour, sendToDesk, type Side, swapTiles, tiled, turn, usedDesks } from "@/lib/tiles";
import { Modal } from "./ui";
import { type Command, type Layout, useWorkspace } from "./WorkspaceContext";

/** Where two tiles no longer fit next to each other, they go above each other. */
export const NARROW = 640;
const STEP = 0.05;

const room = () => document.querySelector(".workspace-tab-container")?.getBoundingClientRect() ?? { width: 1, height: 1 };

/** A tile is split along its longer side. Notes are easier to read next to each other, so that comes first when in doubt. */
export function longSide(l: Layout, id = l.activeId): Direction {
  const { width, height } = room();
  const rect = (l.tiles ? arrange(l.tiles, width < NARROW).tiles.get(id) : undefined) ?? { w: 1, h: 1 };
  return rect.w * width * 1.3 >= rect.h * height ? "row" : "column";
}

/** Typing goes on in the tile that is active now, once its note is there. */
function focusActive(tries = 10) {
  setTimeout(
    () => {
      const leaf = document.querySelector<HTMLElement>(".workspace-leaf.mod-active");
      if (!leaf || document.querySelector(".modal-container")) return;
      const editor = editorViews.get(leaf.dataset.leaf ?? "");
      if (editor && leaf.contains(editor.dom)) return editor.focus();
      if (!leaf.contains(document.activeElement)) leaf.focus({ preventScroll: true });
      // Not when something else was chosen in the meantime.
      if (tries > 0 && document.activeElement === leaf) focusActive(tries - 1);
    },
    tries === 10 ? 0 : 50,
  );
}

/** After the quick switcher. Not with a finger: the keyboard on the screen would open. */
export const focusOpened = () => window.matchMedia("(pointer: fine)").matches && focusActive();

const SIDES: { side: Side; arrow: string; letter: string; sign: string; to: string }[] = [
  { side: "left", arrow: "ArrowLeft", letter: "KeyH", sign: "←", to: "on the left" },
  { side: "down", arrow: "ArrowDown", letter: "KeyJ", sign: "↓", to: "below" },
  { side: "up", arrow: "ArrowUp", letter: "KeyK", sign: "↑", to: "above" },
  { side: "right", arrow: "ArrowRight", letter: "KeyL", sign: "→", to: "on the right" },
];

/** Keys by their place on the keyboard, so that they are the same in every language. "+" in front: with Shift. */
const KEYS: Record<string, string> = {
  Enter: "tiles:new",
  KeyQ: "tiles:close",
  KeyF: "tiles:zoom",
  KeyS: "tiles:turn",
  KeyB: "tiles:bars",
  Equal: "tiles:grow",
  Minus: "tiles:shrink",
  NumpadAdd: "tiles:grow",
  NumpadSubtract: "tiles:shrink",
  "+Equal": "tiles:grow-outer",
  "+Minus": "tiles:shrink-outer",
  Digit0: "tiles:even",
  Slash: "tiles:help",
};
for (const { side, arrow, letter } of SIDES) {
  for (const code of [arrow, letter]) {
    KEYS[code] = `tiles:go-${side}`;
    KEYS[`+${code}`] = `tiles:move-${side}`;
  }
}
for (let n = 1; n <= DESKS; n++) {
  KEYS[`Digit${n}`] = `tiles:desk-${n}`;
  KEYS[`+Digit${n}`] = `tiles:send-${n}`;
}

export function tilingCommands(at: {
  setLayout: (update: (l: Layout) => Layout) => void;
  blank: () => Leaf;
  openSwitcher: () => void;
  showHelp: () => void;
}): Command[] {
  const change = (update: (l: Layout) => Layout) => () => {
    at.setLayout(update);
    focusActive();
  };
  const next = (l: Layout, side: Side) => neighbour(l, l.activeId, side, room().width < NARROW);
  const available = () => isOn("tiling");
  const commands: Command[] = [
    {
      id: "tiles:new",
      name: "Tiles: Open a note in a new tile",
      hotkey: "Alt + Enter",
      run: () => {
        const leaf = at.blank();
        at.setLayout((l) => ({ ...addTile(l, l.activeId, leaf, longSide(l)), activeId: leaf.id }));
        at.openSwitcher();
      },
    },
    { id: "tiles:close", name: "Tiles: Close this tile", hotkey: "Alt + Q", run: change((l) => closeTab(l, l.activeId, at.blank)) },
    { id: "tiles:zoom", name: "Tiles: Show only this tile, or all", hotkey: "Alt + F", run: change((l) => (l.tiles ? { ...l, zoomed: !l.zoomed } : l)) },
    { id: "tiles:turn", name: "Tiles: Switch between side by side and stacked", hotkey: "Alt + S", run: change((l) => turn(l, l.activeId)) },
    ...SIDES.map(({ side, sign, to }) => ({
      id: `tiles:go-${side}`,
      name: `Tiles: Go to the tile ${to}`,
      hotkey: `Alt + ${sign}`,
      run: change((l) => ({ ...l, activeId: next(l, side) ?? l.activeId })),
    })),
    ...SIDES.map(({ side, sign, to }) => ({
      id: `tiles:move-${side}`,
      name: `Tiles: Swap with the tile ${to}`,
      hotkey: `Alt + Shift + ${sign}`,
      run: change((l) => {
        const other = next(l, side);
        return other ? swapTiles(l, l.activeId, other) : l;
      }),
    })),
    { id: "tiles:grow", name: "Tiles: Make this tile larger", hotkey: "Alt + =", run: change((l) => grow(l, l.activeId, STEP)) },
    { id: "tiles:shrink", name: "Tiles: Make this tile smaller", hotkey: "Alt + -", run: change((l) => grow(l, l.activeId, -STEP)) },
    { id: "tiles:grow-outer", name: "Tiles: Make this group of tiles larger", hotkey: "Alt + Shift + =", run: change((l) => grow(l, l.activeId, STEP, true)) },
    { id: "tiles:shrink-outer", name: "Tiles: Make this group of tiles smaller", hotkey: "Alt + Shift + -", run: change((l) => grow(l, l.activeId, -STEP, true)) },
    { id: "tiles:even", name: "Tiles: Give all tiles the same room", hotkey: "Alt + 0", run: change(evenOut) },
    {
      id: "tiles:bars",
      name: "Tiles: Hide or show both sidebars",
      hotkey: "Alt + B",
      run: change((l) => ({ ...l, leftOpen: !(l.leftOpen || l.rightOpen), rightOpen: !(l.leftOpen || l.rightOpen) })),
    },
    { id: "tiles:help", name: "Tiles: Show the keyboard shortcuts", hotkey: "Alt + /", run: at.showHelp },
  ];
  for (let n = 1; n <= DESKS; n++) commands.push({ id: `tiles:desk-${n}`, name: `Workspace ${n}: Go to it`, hotkey: `Alt + ${n}`, run: change((l) => goToDesk(l, n, at.blank)) });
  for (let n = 1; n <= DESKS; n++)
    commands.push({
      id: `tiles:send-${n}`,
      name: `Workspace ${n}: Take this tile there`,
      hotkey: `Alt + Shift + ${n}`,
      run: change((l) => {
        const there = l.desks?.[n];
        return sendToDesk(l, l.activeId, n, at.blank, there && longSide({ ...l, ...there }));
      }),
    });
  return commands.map((c) => ({ ...c, available }));
}

export function useTilingKeys() {
  const { commands, layout } = useWorkspace();
  const on = useFeature("tiling");
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.getModifierState("AltGraph") || e.isComposing) return;
      const id = KEYS[(e.shiftKey ? "+" : "") + e.code];
      if (!id || document.querySelector(".modal-container, .menu")) return;
      // With one tile, Alt and an arrow go back and forward, or move a line.
      if (/^tiles:(go|move)-/.test(id) && !layout.tiles) return;
      e.preventDefault();
      e.stopPropagation();
      // Holding a key repeats only what can be done in steps.
      if (e.repeat && !/^tiles:(go|grow|shrink)/.test(id)) return;
      commands.find((c) => c.id === id)?.run();
    };
    // Before the editor, which has its own use for some of them.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [on, commands, layout.tiles]);
}

/** The workspaces in use, once there is more than one. */
export function DeskSwitcher() {
  useTilingKeys();
  const { layout, commands } = useWorkspace();
  const on = useFeature("tiling");
  const used = usedDesks(layout);
  const now = layout.desk ?? 1;
  if (!on || (used.length < 2 && now === 1)) return null;
  return (
    <div className="desk-switcher" role="group" aria-label="Workspaces">
      {used.map((n) => (
        <button key={n} className={n === now ? "is-active" : ""} aria-label={`Workspace ${n}`} aria-pressed={n === now} title={`Workspace ${n} (Alt + ${n})`} onClick={() => commands.find((c) => c.id === `tiles:desk-${n}`)?.run()}>
          {n}
        </button>
      ))}
    </div>
  );
}

export function SplitButton() {
  const { layout, toggleSplit } = useWorkspace();
  const split = useFeature("split");
  const tiling = useFeature("tiling");
  if (!split && !tiling) return null;
  const count = tiled(layout).length;
  const label = layout.zoomed ? "Show all tiles" : count > 2 ? "Show only this tile" : count === 2 ? "Show one tab" : "Show two tabs";
  return (
    <button className={`clickable-icon split-toggle${count > 1 ? " is-active" : ""}`} aria-label={label} title={label} aria-pressed={count > 1} onClick={toggleSplit}>
      {count > 2 && !layout.zoomed ? <Maximize2 size={18} /> : <Columns2 size={18} />}
    </button>
  );
}

/** What an empty tab says about tiles. */
export function TileActions() {
  const { commands } = useWorkspace();
  const on = useFeature("tiling");
  if (!on) return null;
  const run = (id: string) => commands.find((c) => c.id === id)?.run();
  return (
    <>
      <div className="empty-state-action" onClick={() => run("tiles:new")}>
        Open a note in a new tile (Alt + Enter)
      </div>
      <div className="empty-state-action mod-keyboard" onClick={() => run("tiles:help")}>
        All shortcuts for tiles (Alt + /)
      </div>
    </>
  );
}

const HELP: [string, [string[], string][]][] = [
  [
    "Tiles",
    [
      [["Enter"], "Open a note in a new tile"],
      [["Q"], "Close the tile"],
      [["← ↓ ↑ →", "H J K L"], "Go to another tile"],
      [["Shift + ← ↓ ↑ →"], "Swap with another tile"],
      [["F"], "Show only this tile, or all"],
      [["B"], "Hide or show both sidebars"],
    ],
  ],
  [
    "Size",
    [
      [["=", "-"], "Larger or smaller"],
      [["Shift + =", "Shift + -"], "The same for its group"],
      [["0"], "The same room for all"],
      [["S"], "Side by side, or stacked"],
    ],
  ],
  [
    "Workspaces",
    [
      [["1 – 9"], "Go to a workspace"],
      [["Shift + 1 – 9"], "Take the tile there"],
    ],
  ],
];

export function TilingHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Shortcuts for tiles" onClose={onClose} className="mod-tiling-help">
      <p className="setting-item-description">Hold Alt (Option on a Mac) and press:</p>
      {HELP.map(([title, rows]) => (
        <section key={title}>
          <h4>{title}</h4>
          <dl>
            {rows.map(([keys, what]) => (
              <div key={what}>
                <dt>
                  {keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="setting-item-description">Everything is also in the command palette (Ctrl + P), under &quot;Tiles&quot; and &quot;Workspace&quot;.</p>
    </Modal>
  );
}
