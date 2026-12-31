// Tabs shown next to each other as tiles, and workspaces that each have their own tabs and tiles.
// The tiles are a tree: a tile is split in two, either half again, and so on. All tabs stay in one row; those without a
// tile are hidden behind the others.

export interface Leaf {
  id: string;
  path: string | null;
  mode: "source" | "preview";
  history: (string | null)[];
  index: number;
}

export const newLeaf = (path: string | null = null): Leaf => ({
  id: Math.random().toString(36).slice(2),
  path,
  mode: "source",
  history: [path],
  index: 0,
});

/** Where this device remembers what was open in a vault. */
export const layoutKey = (vaultId: string) => `notesvault.workspace.${vaultId}`;

/** "row": next to each other. "column": one above the other. `share` is what `a` gets, from 0 to 1. */
export type Direction = "row" | "column";
export type Tiles = string | { dir: Direction; share: number; a: Tiles; b: Tiles };

/** What one workspace has. */
export interface Desk {
  leaves: Leaf[];
  activeId: string;
  /** Only when there is more than one. */
  tiles?: Tiles;
  /** The tile that was used last: a hidden tab that is chosen opens there. */
  tileId?: string;
  /** Only the active tile is shown, over the others. */
  zoomed?: boolean;
}

export interface Desks extends Desk {
  /** The number of the workspace on the screen, from 1. */
  desk?: number;
  /** The others that have something in them. */
  desks?: Record<string, Desk>;
}

export type Side = "left" | "right" | "up" | "down";
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A line between tiles. `path` leads to it: "" is the first split, "ab" the second half of its first half. */
export interface Line {
  path: string;
  dir: Direction;
  share: number;
  rect: Rect;
}

export const DESKS = 9;
export const SMALLEST = 0.15;
const EPS = 1e-6;

const idsOf = (t: Tiles): string[] => (typeof t === "string" ? [t] : [...idsOf(t.a), ...idsOf(t.b)]);
/** The tabs that have a tile. */
export const tiled = (l: Desk): string[] => (l.tiles ? idsOf(l.tiles) : [l.activeId]);
/** The tabs on the screen. */
export const shown = (l: Desk): string[] => (l.zoomed ? [l.activeId] : tiled(l));

function prune(t: Tiles, keep: (id: string) => boolean): Tiles | null {
  if (typeof t === "string") return keep(t) ? t : null;
  const [a, b] = [prune(t.a, keep), prune(t.b, keep)];
  if (!a || !b) return a ?? b;
  return a === t.a && b === t.b ? t : { ...t, a, b };
}

function put(t: Tiles, id: string, by: Tiles): Tiles {
  if (typeof t === "string") return t === id ? by : t;
  return { ...t, a: put(t.a, id, by), b: put(t.b, id, by) };
}

const renamed = (t: Tiles, to: (id: string) => string): Tiles => (typeof t === "string" ? to(t) : { ...t, a: renamed(t.a, to), b: renamed(t.b, to) });

/** Keeps the tiles in order after any change: closed tabs leave them, and the active tab always has one. */
export function settle<L extends Desk>(l: L): L {
  if (!l.tiles) return l.zoomed ? { ...l, zoomed: false } : l;
  let tiles = prune(l.tiles, (id) => l.leaves.some((x) => x.id === id));
  if (tiles && !idsOf(tiles).includes(l.activeId)) {
    const ids = idsOf(tiles);
    tiles = put(tiles, l.tileId && ids.includes(l.tileId) ? l.tileId : ids[0], l.activeId);
  }
  if (!tiles || typeof tiles === "string") return { ...l, tiles: undefined, tileId: undefined, zoomed: false };
  return tiles === l.tiles && l.tileId === l.activeId ? l : { ...l, tiles, tileId: l.activeId };
}

/** The other tiles, those that share the closest split first. */
export function others(l: Desk, id: string): Leaf[] {
  const walk = (t: Tiles): string[] | null => {
    if (typeof t === "string") return t === id ? [] : null;
    const a = walk(t.a);
    if (a) return [...a, ...idsOf(t.b)];
    const b = walk(t.b);
    return b && [...b, ...idsOf(t.a)];
  };
  return ((l.tiles ? walk(l.tiles) : null) ?? []).flatMap((x) => l.leaves.find((leaf) => leaf.id === x) ?? []);
}

/** Splits the tile of `from` for a tab, which may be a new one. `from` stays the active one. */
export function addTile<L extends Desk>(l: L, from: string, leaf: Leaf, dir: Direction = "row"): L {
  if (from === leaf.id) return l;
  const leaves = l.leaves.some((x) => x.id === leaf.id) ? l.leaves : l.leaves.flatMap((x) => (x.id === from ? [x, leaf] : [x]));
  const base = settle({ ...l, leaves, activeId: from });
  const rest = prune(base.tiles ?? from, (id) => id !== leaf.id) ?? from;
  return { ...base, tiles: put(rest, from, { dir, share: 0.5, a: from, b: leaf.id }), tileId: from, zoomed: false };
}

/** Shows a tab in the tile next to `from`, which stays the active one. Without another tile, it gets one. */
export function showBeside<L extends Desk>(l: L, from: string, leaf: Leaf): L {
  const base = settle({ ...l, activeId: from });
  if (tiled(base).includes(leaf.id)) return { ...base, zoomed: false };
  const other = others(base, from)[0];
  if (!other) return addTile(base, from, leaf);
  const leaves = base.leaves.some((x) => x.id === leaf.id) ? base.leaves : base.leaves.flatMap((x) => (x.id === from ? [x, leaf] : [x]));
  return { ...base, leaves, tiles: put(base.tiles!, other.id, leaf.id), zoomed: false };
}

/** Shows these tabs, new ones among them, in columns from left to right, each with its tiles from top to bottom. All others stay behind them. */
export function layOut<L extends Desk>(l: L, columns: Leaf[][]): L {
  const nest = (parts: Tiles[], dir: Direction): Tiles => (parts.length === 1 ? parts[0] : { dir, share: 1 / parts.length, a: parts[0], b: nest(parts.slice(1), dir) });
  const all = columns.flat();
  if (!all.length) return l;
  const leaves = [...l.leaves, ...all.filter((x) => !l.leaves.some((y) => y.id === x.id))];
  const activeId = all.some((x) => x.id === l.activeId) ? l.activeId : all[0].id;
  return settle({ ...l, leaves, activeId, tiles: nest(columns.filter((c) => c.length).map((c) => nest(c.map((x) => x.id), "column")), "row"), tileId: activeId, zoomed: false });
}

/** Closes a tab. Its tile goes with it, and the closest one gets the room. */
export function closeTab<L extends Desk>(l: L, id: string, blank: () => Leaf): L {
  const index = l.leaves.findIndex((x) => x.id === id);
  if (index < 0) return l;
  let leaves = l.leaves.filter((x) => x.id !== id);
  if (leaves.length === 0) leaves = [blank()];
  const activeId = l.activeId === id ? (others(l, id)[0] ?? leaves[Math.min(index, leaves.length - 1)]).id : l.activeId;
  return settle({ ...l, leaves, activeId });
}

/** Where everything is, from 0 to 1. In a narrow window all tiles go below each other. */
export function arrange(t: Tiles, narrow = false): { tiles: Map<string, Rect>; lines: Line[] } {
  const tiles = new Map<string, Rect>();
  const lines: Line[] = [];
  const walk = (node: Tiles, rect: Rect, path: string) => {
    if (typeof node === "string") return void tiles.set(node, rect);
    const dir = narrow ? "column" : node.dir;
    const { x, y, w, h } = rect;
    const s = node.share;
    lines.push({ path, dir, share: s, rect });
    walk(node.a, dir === "row" ? { x, y, w: w * s, h } : { x, y, w, h: h * s }, path + "a");
    walk(node.b, dir === "row" ? { x: x + w * s, y, w: w * (1 - s), h } : { x, y: y + h * s, w, h: h * (1 - s) }, path + "b");
  };
  walk(t, { x: 0, y: 0, w: 1, h: 1 }, "");
  return { tiles, lines };
}

/** The tile next to one: the closest on that side, and of those the one that lies beside most of it. */
export function neighbour(l: Desk, id: string, side: Side, narrow = false): string | null {
  if (!l.tiles) return null;
  const { tiles } = arrange(l.tiles, narrow);
  const me = tiles.get(id);
  if (!me) return null;
  let best: { id: string; gap: number; along: number } | null = null;
  for (const [other, r] of tiles) {
    if (other === id) continue;
    const gap = { left: me.x - (r.x + r.w), right: r.x - (me.x + me.w), up: me.y - (r.y + r.h), down: r.y - (me.y + me.h) }[side];
    const along =
      side === "left" || side === "right"
        ? Math.min(me.y + me.h, r.y + r.h) - Math.max(me.y, r.y)
        : Math.min(me.x + me.w, r.x + r.w) - Math.max(me.x, r.x);
    if (gap < -EPS || along < EPS) continue;
    if (!best || gap < best.gap - EPS || (gap < best.gap + EPS && along > best.along + EPS)) best = { id: other, gap, along };
  }
  return best?.id ?? null;
}

export function swapTiles<L extends Desk>(l: L, a: string, b: string): L {
  return l.tiles ? { ...l, tiles: renamed(l.tiles, (t) => (t === a ? b : t === b ? a : t)) } : l;
}

/** Puts a tile at one side of another one, which gives it half of its room. */
export function moveTile<L extends Desk>(l: L, id: string, to: string, side: Side): L {
  const all = tiled(l);
  if (!l.tiles || id === to || !all.includes(id) || !all.includes(to)) return l;
  const isFirst = side === "left" || side === "up";
  const both: Tiles = { dir: side === "left" || side === "right" ? "row" : "column", share: 0.5, a: isFirst ? id : to, b: isFirst ? to : id };
  return settle({ ...l, tiles: put(prune(l.tiles, (t) => t !== id)!, to, both) });
}

type Split = Exclude<Tiles, string>;
function changeAt(t: Tiles, path: string, change: (s: Split) => Split): Tiles {
  if (typeof t === "string") return t;
  if (!path) return change(t);
  return path[0] === "a" ? { ...t, a: changeAt(t.a, path.slice(1), change) } : { ...t, b: changeAt(t.b, path.slice(1), change) };
}

function pathTo(t: Tiles, id: string): string | null {
  if (typeof t === "string") return t === id ? "" : null;
  const a = pathTo(t.a, id);
  if (a !== null) return "a" + a;
  const b = pathTo(t.b, id);
  return b === null ? null : "b" + b;
}

export function setShare<L extends Desk>(l: L, path: string, share: number): L {
  const kept = Math.min(1 - SMALLEST, Math.max(SMALLEST, share));
  return l.tiles ? { ...l, tiles: changeAt(l.tiles, path, (s) => ({ ...s, share: kept })) } : l;
}

/** Makes a tile larger, or smaller. `outer`: together with the one it shares a split with. */
export function grow<L extends Desk>(l: L, id: string, by: number, outer = false): L {
  const path = l.tiles && pathTo(l.tiles, id);
  if (!path) return l;
  const at = Math.max(0, path.length - (outer ? 2 : 1));
  const split = path.slice(0, at);
  const share = arrange(l.tiles!).lines.find((x) => x.path === split)!.share;
  return setShare(l, split, share + (path[at] === "a" ? by : -by));
}

/** Gives a tile this part of the width or height of all, as far as the tiles around it let it. */
export function sizeTo<L extends Desk>(l: L, id: string, dir: Direction, share: number): L {
  const path = l.tiles && pathTo(l.tiles, id);
  if (!path) return l;
  const { tiles, lines } = arrange(l.tiles!);
  const line = lines.filter((x) => x.dir === dir && path.startsWith(x.path)).sort((a, b) => b.path.length - a.path.length)[0];
  if (!line) return l;
  const isFirst = path[line.path.length] === "a";
  const size = dir === "row" ? tiles.get(id)!.w : tiles.get(id)!.h;
  const now = isFirst ? line.share : 1 - line.share;
  const next = (now * share) / size;
  return setShare({ ...l, zoomed: false }, line.path, isFirst ? next : 1 - next);
}

/** Moves a tile to one side, over the whole length of it. The others share the rest as before. @param blank For the rest, when there is no other tab. */
export function putAtSide<L extends Desk>(l: L, id: string, side: Side, share: number, blank: () => Leaf): L {
  const other = l.leaves.find((x) => x.id !== id) ?? blank();
  const leaves = l.leaves.some((x) => x.id === other.id) ? l.leaves : [...l.leaves, other];
  const rest = (l.tiles && prune(l.tiles, (x) => x !== id)) || other.id;
  const isFirst = side === "left" || side === "up";
  const dir: Direction = side === "left" || side === "right" ? "row" : "column";
  return { ...l, leaves, activeId: id, tileId: id, zoomed: false, tiles: { dir, share: isFirst ? share : 1 - share, a: isFirst ? id : rest, b: isFirst ? rest : id } };
}

// ---------- layouts that are kept ----------

/** Tiles without tabs: their names are numbers, for the files in `paths`. Null is an empty tab. */
export interface Arrangement {
  tiles: Tiles;
  paths: (string | null)[];
}

export function arrangementOf(l: Desk): Arrangement {
  const ids = tiled(l);
  return { tiles: renamed(l.tiles ?? l.activeId, (id) => String(ids.indexOf(id))), paths: ids.map((id) => l.leaves.find((x) => x.id === id)?.path ?? null) };
}

/** Shows them again. Tabs that are open are used; the others stay behind. What `isThere` does not know gets no tile. Null when nothing is left. */
export function withArrangement<L extends Desk>(l: L, { tiles, paths }: Arrangement, isThere: (path: string) => boolean): L | null {
  const used: Leaf[] = [];
  const leaves = paths.map((path) => {
    if (path !== null && !isThere(path)) return null;
    const leaf = l.leaves.find((x) => x.path === path && !used.includes(x)) ?? newLeaf(path);
    used.push(leaf);
    return leaf;
  });
  const kept = prune(tiles, (n) => !!leaves[Number(n)]);
  if (!kept) return null;
  const activeId = used[0].id;
  return settle({ ...l, leaves: [...l.leaves, ...used.filter((x) => !l.leaves.includes(x))], activeId, tileId: activeId, zoomed: false, tiles: renamed(kept, (n) => leaves[Number(n)]!.id) });
}

/** From next to each other to above each other, and back. */
export function turn<L extends Desk>(l: L, id: string): L {
  const path = l.tiles && pathTo(l.tiles, id);
  return path ? { ...l, tiles: changeAt(l.tiles!, path.slice(0, -1), (s) => ({ ...s, dir: s.dir === "row" ? "column" : "row" })) } : l;
}

export const evenOut = <L extends Desk>(l: L): L => {
  // Every tile gets the same room, however the splits are nested.
  const even = (t: Tiles): Tiles => (typeof t === "string" ? t : { ...t, share: idsOf(t.a).length / idsOf(t).length, a: even(t.a), b: even(t.b) });
  return l.tiles ? { ...l, tiles: even(l.tiles) } : l;
};

// ---------- workspaces ----------

const isBlank = (d: Desk) => d.leaves.length === 1 && d.leaves[0].path === null;
const deskOf = ({ leaves, activeId, tiles, tileId, zoomed }: Desk): Desk => ({ leaves, activeId, tiles, tileId, zoomed });

/** The numbers of the workspaces with something in them, and of the one on the screen. */
export const usedDesks = (l: Desks): number[] => [...new Set([l.desk ?? 1, ...Object.keys(l.desks ?? {}).map(Number)])].sort((a, b) => a - b);

export function goToDesk<L extends Desks>(l: L, to: number, blank: () => Leaf): L {
  const from = l.desk ?? 1;
  if (to === from || to < 1 || to > DESKS) return l;
  const { [to]: next, ...desks } = l.desks ?? {};
  const leaf = blank();
  if (!isBlank(l)) desks[from] = deskOf(l);
  return { ...l, ...deskOf(next ?? { leaves: [leaf], activeId: leaf.id }), desk: to, desks };
}

/** Takes a tab along to another workspace, where it gets a tile. */
export function sendToDesk<L extends Desks>(l: L, id: string, to: number, blank: () => Leaf, dir?: Direction): L {
  const leaf = l.leaves.find((x) => x.id === id);
  if (!leaf || to === (l.desk ?? 1) || to < 1 || to > DESKS) return l;
  const there = goToDesk(closeTab(l, id, blank), to, blank);
  if (isBlank(there)) return { ...there, leaves: [leaf], activeId: id };
  return { ...addTile(there, there.activeId, leaf, dir), activeId: id, tileId: id };
}

/** All tabs in one workspace, for when there is no way to get to the others. */
export function joinDesks<L extends Desks>(l: L): L {
  const more = Object.values(l.desks ?? {}).flatMap((d) => d.leaves);
  return { ...l, leaves: [...l.leaves, ...more], desk: 1, desks: {} };
}

/** Every tab, also of the workspaces that are not on the screen. */
export const allLeaves = (l: Desks): Leaf[] => [...l.leaves, ...Object.values(l.desks ?? {}).flatMap((d) => d.leaves)];

export function mapLeaves<L extends Desks>(l: L, change: (leaf: Leaf) => Leaf): L {
  const desks = l.desks && Object.fromEntries(Object.entries(l.desks).map(([n, d]) => [n, { ...d, leaves: d.leaves.map(change) }]));
  return { ...l, leaves: l.leaves.map(change), desks };
}

/** A layout that was saved when there could only be two: one tab next to the active one. */
export function fromTwoPanes<L extends Desk>(saved: L & { sideId?: string | null; mainId?: string | null; sideShare?: number }): L {
  const { sideId, mainId, sideShare = 0.5, ...l } = saved;
  if (!sideId || !mainId || l.tiles) return l as unknown as L;
  return { ...(l as unknown as L), tiles: { dir: "row", share: 1 - sideShare, a: mainId, b: sideId } };
}
