"use client";

import { useEffect, useRef, useState } from "react";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

const SMALLEST = 0.2;
/** Where two panes no longer fit next to each other, they go above each other. */
const NARROW = 640;

/** Shows the active tab, or two of them. The others stay as they are, hidden. */
export function Panes({ children }: { children: (leaf: Leaf) => React.ReactNode }) {
  const { layout, setLayout, setActiveLeaf, activeLeaf, panes } = useWorkspace();
  const host = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  const share = layout.sideShare ?? 0.5;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setStacked(entry.contentRect.width < NARROW));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  const setShare = (value: number) => setLayout((l) => ({ ...l, sideShare: Math.min(1 - SMALLEST, Math.max(SMALLEST, value)) }));

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("is-resizing");
    const move = (ev: PointerEvent) => {
      const box = host.current!.getBoundingClientRect();
      setShare(stacked ? (box.bottom - ev.clientY) / box.height : (box.right - ev.clientX) / box.width);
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
    <div className={`workspace-tab-container${panes.side ? " is-split" : ""}${stacked ? " is-stacked" : ""}`} ref={host}>
      {layout.leaves.map((leaf) => {
        const side = leaf.id === panes.side;
        const visible = side || leaf.id === panes.main;
        return (
          <div
            key={leaf.id}
            className={`workspace-leaf${leaf.id === activeLeaf.id ? " mod-active" : ""}`}
            style={!visible ? { display: "none" } : panes.side ? { flex: `${side ? share : 1 - share} 1 0`, order: side ? 2 : 0 } : undefined}
            onPointerDownCapture={() => visible && leaf.id !== activeLeaf.id && setActiveLeaf(leaf.id)}
            onFocusCapture={() => visible && leaf.id !== activeLeaf.id && setActiveLeaf(leaf.id)}
          >
            {children(leaf)}
          </div>
        );
      })}
      {panes.side && (
        <div
          className="pane-divider"
          role="separator"
          aria-label="Resize the panes"
          aria-orientation={stacked ? "horizontal" : "vertical"}
          aria-valuenow={Math.round((1 - share) * 100)}
          tabIndex={0}
          onPointerDown={drag}
          onDoubleClick={() => setShare(0.5)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: 0.05, ArrowUp: 0.05, ArrowRight: -0.05, ArrowDown: -0.05 }[e.key];
            if (!step) return;
            e.preventDefault();
            setShare(share + step);
          }}
        />
      )}
    </div>
  );
}
