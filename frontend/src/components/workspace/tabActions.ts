// Tabs and what is shown next to each other.

import { isSource } from "@/lib/cite/place";
import { isOn } from "@/lib/features";
import { addTile, closeTab, newLeaf, others, showBeside, tiled } from "@/lib/tiles";
import { key } from "@/lib/vault/paths";
import { type ActionCore, activeOf } from "./actionCore";
import { longSide } from "./tiling";
import type { Jump, Leaf, Workspace } from "./WorkspaceContext";

interface Options extends Pick<ActionCore, "setLayout" | "layoutNow">, Pick<Workspace, "takeNotes"> {
  setJump: (jump: Jump) => void;
}

export function tabActions({ setLayout, layoutNow, setJump, takeNotes }: Options) {
  const updateLeaf = (id: string, fn: (leaf: Leaf) => Leaf) =>
    setLayout((l) => ({ ...l, leaves: l.leaves.map((leaf) => (leaf.id === id ? fn(leaf) : leaf)) }));

  const openFile: Workspace["openFile"] = (path, options) => {
    const current = layoutNow();
    const active = activeOf(current);
    const jumpIn = (leafId: string) => options?.to && setJump({ ...options.to, leafId, path });
    if (options?.newLeaf || !active) {
      const leaf = newLeaf(path);
      jumpIn(leaf.id);
      setLayout((l) => {
        const at = l.leaves.findIndex((x) => x.id === l.activeId) + 1;
        const leaves = [...l.leaves];
        leaves.splice(at, 0, leaf);
        return { ...l, leaves, activeId: leaf.id };
      });
      return;
    }
    jumpIn(active.id);
    if (active.path === path) return;
    updateLeaf(active.id, (leaf) => {
      const history = [...leaf.history.slice(0, leaf.index + 1), path];
      return { ...leaf, path, history, index: history.length - 1 };
    });
  };

  const openBeside: Workspace["openBeside"] = (path, from, to) => {
    const l = layoutNow();
    const has = (x?: Leaf) => !!x?.path && key(x.path) === key(path);
    const beside = others(l, from).find(has);
    const own = l.leaves.find((x) => x.id === from);
    const leaf = has(own) ? own! : (beside ?? l.leaves.find((x) => x.id !== from && has(x)) ?? newLeaf(path));
    if (leaf.id !== from)
      setLayout((now) => {
        const beside = showBeside(now, from, leaf);
        return isOn("split") || isOn("tiling") ? beside : { ...beside, activeId: leaf.id, tiles: undefined };
      });
    if (to) setJump({ ...to, leafId: leaf.id, path });
  };

  const toggleSplit = () => {
    const l = layoutNow();
    const count = tiled(l).length;
    if (l.zoomed || count > 2) return setLayout((now) => ({ ...now, zoomed: !now.zoomed }));
    if (count === 2) return setLayout((now) => ({ ...now, tiles: undefined }));
    const at = l.leaves.findIndex((x) => x.id === l.activeId);
    const path = l.leaves[at]?.path;
    if (path && isSource(path) && l.leaves.length === 1) return void takeNotes(l.activeId);
    setLayout((now) => showBeside(now, now.activeId, l.leaves[at + 1] ?? l.leaves[at - 1] ?? newLeaf()));
  };

  const show: Workspace["showBeside"] = (id) =>
    setLayout((l) => {
      const leaf = l.leaves.find((x) => x.id === id);
      if (!leaf) return l;
      if (id !== l.activeId) return isOn("tiling") && !tiled(l).includes(id) ? addTile(l, l.activeId, leaf, longSide(l)) : showBeside(l, l.activeId, leaf);
      // The active tab itself goes beside another one.
      const other = others(l, id)[0] ?? l.leaves.find((x) => x.id !== id);
      return other ? showBeside(l, other.id, leaf) : l;
    });

  return {
    openFile,
    openBeside,
    toggleSplit,
    showBeside: show,
    closeLeaf: (id) => setLayout((l) => closeTab(l, id, newLeaf)),
    newTab: () => {
      const leaf = newLeaf();
      setLayout((l) => ({ ...l, leaves: [...l.leaves, leaf], activeId: leaf.id }));
    },
    setActiveLeaf: (id) => setLayout((l) => ({ ...l, activeId: id })),
    setMode: (id, mode) => updateLeaf(id, (leaf) => ({ ...leaf, mode })),
    navigate: (id, delta) =>
      updateLeaf(id, (leaf) => {
        const index = leaf.index + delta;
        if (index < 0 || index >= leaf.history.length) return leaf;
        return { ...leaf, index, path: leaf.history[index] };
      }),
  } satisfies Partial<Workspace>;
}
