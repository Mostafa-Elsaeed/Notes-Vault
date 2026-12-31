"use client";

import { useEffect, useRef, useState } from "react";
import { allLeaves, arrange, type Line, type Rect, setShare } from "@/lib/tiles";
import { TileSpots, useTileDrag } from "./TileDrag";
import { NARROW } from "./tiling";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

const place = ({ x, y, w, h }: Rect) => ({ "--x": x, "--y": y, "--w": w, "--h": h }) as React.CSSProperties;

/** Shows the active tab, or several as tiles. The others stay as they are, hidden; also those of other workspaces. */
export function Panes({ children }: { children: (leaf: Leaf) => React.ReactNode }) {
  const { layout, setLayout, setActiveLeaf, activeLeaf, panes } = useWorkspace();
  const host = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const { start, moving } = useTileDrag();
  const split = panes.length > 1 && layout.tiles ? arrange(layout.tiles, narrow) : null;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  // In an order that never changes: a saved page would load again when its element is moved.
  const leaves = allLeaves(layout).sort((a, b) => (a.id < b.id ? -1 : 1));

  return (
    <div className={`workspace-tab-container${split ? " is-split" : ""}`} ref={host}>
      {leaves.map((leaf) => {
        const visible = panes.includes(leaf.id);
        const rect = split?.tiles.get(leaf.id);
        return (
          <div
            key={leaf.id}
            data-leaf={leaf.id}
            tabIndex={-1}
            className={`workspace-leaf${leaf.id === activeLeaf.id ? " mod-active" : ""}`}
            style={!visible ? { display: "none" } : rect && place(rect)}
            onPointerDownCapture={() => visible && leaf.id !== activeLeaf.id && setActiveLeaf(leaf.id)}
            onPointerDown={rect && ((e) => start(e, leaf.id))}
            onFocusCapture={() => visible && leaf.id !== activeLeaf.id && setActiveLeaf(leaf.id)}
          >
            {children(leaf)}
            {rect && moving && moving !== leaf.id && <TileSpots id={leaf.id} narrow={narrow} />}
          </div>
        );
      })}
      {split?.lines.map((line) => <Divider key={line.path} line={line} host={host} setShare={(share) => setLayout((l) => setShare(l, line.path, share))} />)}
    </div>
  );
}

function Divider({ line, host, setShare }: { line: Line; host: React.RefObject<HTMLDivElement | null>; setShare: (share: number) => void }) {
  const { rect, share } = line;
  const row = line.dir === "row";

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("is-resizing");
    const move = (ev: PointerEvent) => {
      const box = host.current!.getBoundingClientRect();
      setShare(row ? ((ev.clientX - box.left) / box.width - rect.x) / rect.w : ((ev.clientY - box.top) / box.height - rect.y) / rect.h);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", end);
      document.body.classList.remove("is-resizing");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", end);
  };

  return (
    <div
      className={`pane-divider mod-${line.dir}`}
      style={place(row ? { ...rect, x: rect.x + rect.w * share, w: 0 } : { ...rect, y: rect.y + rect.h * share, h: 0 })}
      role="separator"
      aria-label="Resize the panes"
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      onPointerDown={drag}
      onDoubleClick={() => setShare(0.5)}
      onKeyDown={(e) => {
        const step = e.altKey ? 0 : { ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 }[e.key];
        if (!step) return;
        e.preventDefault();
        setShare(share + step);
      }}
    />
  );
}
