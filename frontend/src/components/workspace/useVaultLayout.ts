import { useCallback, useEffect, useRef, useState } from "react";
import type { EntryStat } from "@/lib/api";
import { isOn, useFeatures } from "@/lib/features";
import { allLeaves, fromTwoPanes, joinDesks, layoutKey, mapLeaves, newLeaf, settle, tiled } from "@/lib/tiles";
import { reveal } from "@/lib/tools";
import { key } from "@/lib/vault/paths";
import type { SaveQueue } from "@/lib/vault/SaveQueue";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { Layout, Panel } from "./WorkspaceContext";

/** A panel is shown in the sidebar where the user has it. */
export const withPanel = (l: Layout, panel: Panel, tool: string = panel): Layout => ({ ...l, ...reveal(panel, tool) }) as Layout;

function loadLayout(vaultId: string): Layout {
  const fallback = newLeaf();
  const defaults: Layout = {
    leaves: [fallback],
    activeId: fallback.id,
    leftOpen: true,
    rightOpen: true,
    leftTab: "files",
    rightTab: "backlinks",
    leftWidth: 280,
    rightWidth: 300,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey(vaultId)) ?? "null") as Layout | null;
    if (saved?.leaves?.length) return settle(fromTwoPanes({ ...defaults, ...saved }));
  } catch {
    /* ignore corrupt layout */
  }
  return defaults;
}

/** The tabs, tiles and sidebars of a vault, as they were left on this device. */
export function useVaultLayout(vault: VaultStore, saves: SaveQueue) {
  const [layout, setLayoutState] = useState<Layout>(() => loadLayout(vault.id));
  const layoutRef = useRef(layout);
  /** For what happens later than the last drawing. */
  const layoutNow = useCallback(() => layoutRef.current, []);
  const setLayout = useCallback((update: (l: Layout) => Layout) => setLayoutState((l) => settle(update(l))), []);
  const features = useFeatures();
  const splitOn = isOn("split", features);
  const tilingOn = isOn("tiling", features);

  useEffect(() => {
    layoutRef.current = layout;
    localStorage.setItem(layoutKey(vault.id), JSON.stringify(layout));
  }, [layout, vault.id]);

  if (!tilingOn && ((layout.desk ?? 1) > 1 || allLeaves(layout).length > layout.leaves.length)) setLayoutState(joinDesks);
  if (layout.tiles && !tilingOn && (!splitOn || tiled(layout).length > 2)) setLayoutState((l) => settle({ ...l, tiles: undefined }));

  // Tabs follow their files, whoever moves them.
  useEffect(() => {
    const ref = vault.on("rename", (entry: EntryStat, from: string) => {
      saves.move(from, entry.path);
      const moved = (path: string | null) => (path && key(path) === key(from) ? entry.path : path);
      setLayout((l) => mapLeaves(l, (leaf) => ({ ...leaf, path: moved(leaf.path), history: leaf.history.map(moved) })));
    });
    return () => vault.offref(ref);
  }, [vault, saves, setLayout]);

  return { layout, setLayout, layoutNow };
}
