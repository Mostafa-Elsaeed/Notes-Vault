"use client";

// Notes as tiles, with the keyboard, in the manner of the window manager Hyprland. The layout itself is in lib/tiles.ts.
// Alt is the key for it: systems keep the Windows and Command keys for themselves.

import { ArrowDown, ArrowUp, Columns2, Keyboard, Maximize2 } from "@/components/ui/appIcons";
import { isOn, useFeature } from "@/lib/features";
import { editorViews } from "@/lib/plugins/editors";
import { addTile, arrange, closeTab, DESKS, type Direction, evenOut, goToDesk, grow, type Leaf, neighbour, sendToDesk, type Side, swapTiles, tiled, turn, usedDesks } from "@/lib/tiles";
import { type MenuItem, Modal } from "./ui";
import { EmptyAction } from "./EmptyAction";
import { useKeyHint } from "./useShortcuts";
import { type Command, type Layout, useWorkspace, type Workspace } from "./WorkspaceContext";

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

const SIDES: { side: Side; arrow: string; letter: string; to: string }[] = [
  { side: "left", arrow: "ArrowLeft", letter: "H", to: "on the left" },
  { side: "down", arrow: "ArrowDown", letter: "J", to: "below" },
  { side: "up", arrow: "ArrowUp", letter: "K", to: "above" },
  { side: "right", arrow: "ArrowRight", letter: "L", to: "on the right" },
];

export function tilingCommands(at: {
  layout: () => Layout;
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
  // With one tile, Alt and an arrow go back and forward, or move a line.
  const several = { when: () => !!at.layout().tiles, whenText: "While there are several tiles" };
  const commands: Command[] = [
    {
      id: "tiles:new",
      name: "Tiles: Open a note in a new tile",
      keys: ["Alt+Enter"],
      run: () => {
        const leaf = at.blank();
        at.setLayout((l) => ({ ...addTile(l, l.activeId, leaf, longSide(l)), activeId: leaf.id }));
        at.openSwitcher();
      },
    },
    { id: "tiles:close", name: "Tiles: Close this tile", keys: ["Alt+Q"], run: change((l) => closeTab(l, l.activeId, at.blank)) },
    { id: "tiles:zoom", name: "Tiles: Show only this tile, or all", keys: ["Alt+F"], run: change((l) => (l.tiles ? { ...l, zoomed: !l.zoomed } : l)) },
    { id: "tiles:turn", name: "Tiles: Switch between side by side and stacked", keys: ["Alt+S"], run: change((l) => turn(l, l.activeId)) },
    ...SIDES.map(({ side, arrow, letter, to }) => ({
      id: `tiles:go-${side}`,
      name: `Tiles: Go to the tile ${to}`,
      keys: [`Alt+${arrow}`, `Alt+${letter}`],
      repeats: true,
      ...several,
      run: change((l) => ({ ...l, activeId: next(l, side) ?? l.activeId })),
    })),
    ...SIDES.map(({ side, arrow, letter, to }) => ({
      id: `tiles:move-${side}`,
      name: `Tiles: Swap with the tile ${to}`,
      // Alt + Shift + H opens the habits.
      keys: [`Alt+Shift+${arrow}`, ...(letter === "H" ? [] : [`Alt+Shift+${letter}`])],
      ...several,
      run: change((l) => {
        const other = next(l, side);
        return other ? swapTiles(l, l.activeId, other) : l;
      }),
    })),
    { id: "tiles:grow", repeats: true, name: "Tiles: Make this tile larger", keys: ["Alt+="], run: change((l) => grow(l, l.activeId, STEP)) },
    { id: "tiles:shrink", repeats: true, name: "Tiles: Make this tile smaller", keys: ["Alt+-"], run: change((l) => grow(l, l.activeId, -STEP)) },
    { id: "tiles:grow-outer", repeats: true, name: "Tiles: Make this group of tiles larger", keys: ["Alt+Shift+="], run: change((l) => grow(l, l.activeId, STEP, true)) },
    { id: "tiles:shrink-outer", repeats: true, name: "Tiles: Make this group of tiles smaller", keys: ["Alt+Shift+-"], run: change((l) => grow(l, l.activeId, -STEP, true)) },
    { id: "tiles:even", name: "Tiles: Give all tiles the same room", keys: ["Alt+0"], run: change(evenOut) },
    { id: "tiles:help", name: "Tiles: Show the keyboard shortcuts", keys: ["Alt+/"], run: at.showHelp },
  ];
  for (let n = 1; n <= DESKS; n++) commands.push({ id: `tiles:desk-${n}`, name: `Workspace ${n}: Go to it`, keys: [`Alt+${n}`], run: change((l) => goToDesk(l, n, at.blank)) });
  for (let n = 1; n <= DESKS; n++)
    commands.push({
      id: `tiles:send-${n}`,
      name: `Workspace ${n}: Take this tile there`,
      keys: [`Alt+Shift+${n}`],
      run: change((l) => {
        const there = l.desks?.[n];
        return sendToDesk(l, l.activeId, n, at.blank, there && longSide({ ...l, ...there }));
      }),
    });
  return commands.map((c) => ({ ...c, available }));
}

/** The workspaces in use, once there is more than one. */
export function DeskSwitcher() {
  const { layout, commands } = useWorkspace();
  const { hint } = useKeyHint();
  const on = useFeature("tiling");
  const used = usedDesks(layout);
  const now = layout.desk ?? 1;
  if (!on || (used.length < 2 && now === 1)) return null;
  return (
    <div className="desk-switcher" role="group" aria-label="Workspaces">
      {used.map((n) => (
        <button key={n} className={n === now ? "is-active" : ""} aria-label={`Workspace ${n}`} aria-pressed={n === now} title={`Workspace ${n}${hint(`tiles:desk-${n}`)}`} onClick={() => commands.find((c) => c.id === `tiles:desk-${n}`)?.run()}>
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

/** For the menu of a page that is not a file: something else beside it, or only this one. */
export function tileItems({ commands, layout }: Pick<Workspace, "commands" | "layout">): MenuItem[] {
  if (!isOn("tiling")) return [];
  const run = (id: string) => () => commands.find((c) => c.id === id)?.run();
  const isNarrow = room().width < NARROW;
  // Instead of dragging, which not everyone can. With a keyboard there are shortcuts for it.
  const canGo = (side: Side) => isNarrow && !layout.zoomed && !!neighbour(layout, layout.activeId, side, true);
  return [
    { title: "Open a note beside this…", icon: <Columns2 size={16} />, onClick: run("tiles:new") },
    ...(layout.tiles ? [{ title: layout.zoomed ? "Show all tiles" : "Show only this tile", icon: <Maximize2 size={16} />, onClick: run("tiles:zoom") }] : []),
    ...(canGo("up") ? [{ title: "Move up", icon: <ArrowUp size={16} />, onClick: run("tiles:move-up") }] : []),
    ...(canGo("down") ? [{ title: "Move down", icon: <ArrowDown size={16} />, onClick: run("tiles:move-down") }] : []),
  ];
}

/** What an empty tab says about tiles. */
export function TileActions() {
  const { commands } = useWorkspace();
  const on = useFeature("tiling");
  if (!on) return null;
  const run = (id: string) => commands.find((c) => c.id === id)?.run();
  return (
    <>
      <EmptyAction icon={<Columns2 size={18} />} name="Open a note in a new tile" command="tiles:new" onClick={() => run("tiles:new")} />
      <EmptyAction icon={<Keyboard size={18} />} name="All shortcuts for tiles" command="tiles:help" isForKeys onClick={() => run("tiles:help")} />
    </>
  );
}

const sides = (what: string) => SIDES.map(({ side }) => `tiles:${what}-${side}`);
const desks = (what: string) => Array.from({ length: DESKS }, (_, i) => `tiles:${what}-${i + 1}`);

const HELP: [string, [string[], string][]][] = [
  [
    "Tiles",
    [
      [["tiles:new"], "Open a note in a new tile"],
      [["tiles:close"], "Close the tile"],
      [sides("go"), "Go to another tile"],
      [sides("move"), "Swap with another tile"],
      [["tiles:zoom"], "Show only this tile, or all"],
      [["app:toggle-left-sidebar"], "Open or close the left sidebar"],
      [["app:toggle-right-sidebar"], "Open or close the right sidebar"],
      [["tiles:bars"], "Open or close both sidebars"],
    ],
  ],
  [
    "Size",
    [
      [["tiles:grow", "tiles:shrink"], "Larger or smaller"],
      [["tiles:grow-outer", "tiles:shrink-outer"], "The same for its group"],
      [["tiles:even"], "The same room for all"],
      [["tiles:turn"], "Side by side, or stacked"],
    ],
  ],
  [
    "Workspaces",
    [
      [desks("desk"), "Go to a workspace"],
      [desks("send"), "Take the tile there"],
    ],
  ],
];

export function TilingHelp({ onClose }: { onClose: () => void }) {
  const { openSettings } = useWorkspace();
  const { group } = useKeyHint();
  const own = useFeature("shortcuts");
  return (
    <Modal title="Shortcuts for tiles" onClose={onClose} className="mod-tiling-help">
      {HELP.map(([title, rows]) => (
        <section key={title}>
          <h4>{title}</h4>
          <dl>
            {rows.map(([ids, what]) => (
              <div key={what}>
                <dt>{group(ids) ? <kbd>{group(ids)}</kbd> : "–"}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {own && (
        <button
          autoFocus
          onClick={() => {
            onClose();
            openSettings("shortcuts");
          }}
        >
          Change shortcuts…
        </button>
      )}
    </Modal>
  );
}
