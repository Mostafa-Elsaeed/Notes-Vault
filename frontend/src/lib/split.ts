// Two tabs shown next to each other. All tabs stay in one row; one of them is pinned to the second pane.

import type { Layout, Leaf } from "@/components/workspace/WorkspaceContext";

type Split = Pick<Layout, "leaves" | "activeId" | "sideId" | "mainId">;

/** Keeps the panes in order after any change: closed tabs leave them, and the first one follows the active tab. */
export function settle<L extends Split>(l: L): L {
  if (!l.sideId) return l;
  if (l.leaves.length < 2 || !l.leaves.some((x) => x.id === l.sideId)) return { ...l, sideId: null, mainId: null };
  if (l.activeId !== l.sideId) return l.mainId === l.activeId ? l : { ...l, mainId: l.activeId };
  if (l.mainId && l.mainId !== l.sideId && l.leaves.some((x) => x.id === l.mainId)) return l;
  return { ...l, mainId: l.leaves.find((x) => x.id !== l.sideId)!.id };
}

/** The ids of the tabs that are on the screen. */
export function shown(l: Split): { main: string; side: string | null } {
  return l.sideId && l.mainId ? { main: l.mainId, side: l.sideId } : { main: l.activeId, side: null };
}

export function otherPane(l: Split, id: string): Leaf | undefined {
  const { main, side } = shown(l);
  const other = id === side ? main : side;
  return l.leaves.find((x) => x.id === other && x.id !== id);
}

/** Shows a tab in the pane next to `from`, which stays the active one. `leaf` may be a new tab. */
export function showBeside<L extends Split>(l: L, from: string, leaf: Leaf): L {
  const leaves = l.leaves.some((x) => x.id === leaf.id) ? l.leaves : l.leaves.flatMap((x) => (x.id === from ? [x, leaf] : [x]));
  const { side } = shown(l);
  // A tab in the second pane stays there; from anywhere else, the new one goes there.
  return from === side
    ? { ...l, leaves, activeId: from, mainId: leaf.id }
    : { ...l, leaves, activeId: from, mainId: from, sideId: leaf.id };
}
