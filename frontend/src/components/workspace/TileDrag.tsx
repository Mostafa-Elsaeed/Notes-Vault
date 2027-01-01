"use client";

// Moving a tile by its bar: with the mouse at once, with a finger or pen after holding it.

import { useState } from "react";
import { type Desks, moveTile, type Side, swapTiles, tiled } from "@/lib/tiles";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

const KIND = "tile";
const SWAP = "swap";
type Spot = Side | typeof SWAP;

/** Where a tile can be dropped on another one. In a narrow window tiles are only below each other, and two can only swap. */
function spotsFor(count: number, narrow: boolean): Spot[] {
  if (!narrow) return ["left", "right", "up", "down", SWAP];
  return count > 2 ? ["up", "down", SWAP] : [SWAP];
}

const drop = <L extends Desks>(l: L, id: string, to: string, spot: Spot): L => (spot === SWAP ? swapTiles(l, id, to) : moveTile(l, id, to, spot));

/** @returns What starts it, for the element around a tile, and the tile that is on its way. */
export function useTileDrag() {
  const { setLayout } = useWorkspace();
  const [moving, setMoving] = useState<string | null>(null);
  const drag = useCardDrag((id, target) => {
    const [to, spot] = target.split(" ");
    setLayout((l) => drop(l, id, to, spot as Spot));
  });
  const start = (e: React.PointerEvent<HTMLElement>, id: string) => {
    const pressed = e.target as Element;
    const bar = pressed.closest<HTMLElement>(".view-header");
    if (!bar || pressed.closest("button, a, input, select, textarea, [contenteditable=true]")) return;
    drag(e, id, { card: bar, kind: KIND, onStart: () => setMoving(id), onEnd: () => setMoving(null) });
  };
  return { start, moving };
}

/** Lies over a tile while another one is moved. */
export function TileSpots({ id, narrow }: { id: string; narrow: boolean }) {
  const { layout } = useWorkspace();
  return (
    <div className={`tile-spots${narrow ? " is-narrow" : ""}`} aria-hidden>
      {spotsFor(tiled(layout).length, narrow).map((spot, _, all) => (
        <div key={spot} className={`tile-spot mod-${spot}${all.length === 1 ? " is-only" : ""}`} data-drop={`${id} ${spot}`} data-kind={KIND} />
      ))}
    </div>
  );
}
