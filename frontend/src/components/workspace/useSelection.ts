import { useState } from "react";
import { isPicked, NOTHING, rangeTo, type Selection, togglePath } from "@/lib/vault/selection";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** What is picked in the file list. `rows` are the paths that can be seen, from top to bottom. */
export function useSelection(vault: VaultStore, rows: () => string[]) {
  const [selection, setSelection] = useState<Selection>(NOTHING);
  /** Started from the menu, for fingers: every tap picks, until it is closed. */
  const [picking, setPicking] = useState(false);
  // What was moved or deleted, here or on another device, is not picked any more.
  const paths = selection.paths.filter((p) => vault.exists(p));

  return {
    paths,
    active: picking || paths.length > 0,
    picking,
    has: (path: string) => isPicked({ ...selection, paths }, path),
    start: (path: string) => {
      setSelection({ paths: [path], anchor: path });
      setPicking(true);
    },
    clear: () => {
      setSelection((s) => ({ ...s, paths: [] }));
      setPicking(false);
    },
    /** Takes a click when it is for picking. Any other one ends the selection, and is where a range starts. */
    click: (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, path: string) => {
      const add = e.ctrlKey || e.metaKey;
      const now = { ...selection, paths };
      if (e.shiftKey) setSelection(rangeTo(now, path, rows(), add));
      else if (add || picking) setSelection(togglePath(now, path));
      else setSelection({ paths: [], anchor: path });
      return e.shiftKey || add || picking;
    },
  };
}
