"use client";

// The open tabs. They can be put in any order: with the mouse at once, with a finger or pen after holding one.

import { ChevronLeft, ChevronRight, Columns2, Plus, X } from "@/components/ui/appIcons";
import { moveTo } from "@/lib/arrange";
import { isBoard } from "@/lib/board/file";
import { useFeature } from "@/lib/features";
import { basename, isMarkdown, stem } from "@/lib/vault/paths";
import { viewTitle } from "@/lib/viewTab";
import { useCardDrag } from "./useCardDrag";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

const titleOf = ({ path }: Leaf) => viewTitle(path) ?? (path ? (isMarkdown(path) || isBoard(path) ? stem(path) : basename(path)) : "New tab");

/** The room beside the tabs: what is put there becomes the last one. */
const END = "end";

export function TabRow() {
  const ws = useWorkspace();
  const { leaves, activeId } = ws.layout;
  const [split, tiling] = [useFeature("split"), useFeature("tiling")];

  const move = (id: string, target: string) => ws.setLayout((l) => ({ ...l, leaves: moveTo(l.leaves, id, target === END ? l.leaves[l.leaves.length - 1].id : target) }));
  const openMenu = (leaf: Leaf, at: { clientX: number; clientY: number }) => {
    const n = leaves.findIndex((l) => l.id === leaf.id);
    const [before, after] = [leaves[n - 1], leaves[n + 1]];
    ws.showMenu(at as React.MouseEvent, [
      ...(split || tiling ? [{ title: "Show beside", icon: <Columns2 size={16} />, onClick: () => ws.showBeside(leaf.id) }] : []),
      ...(before ? [{ title: "Move left", icon: <ChevronLeft size={16} />, onClick: () => move(leaf.id, before.id) }] : []),
      ...(after ? [{ title: "Move right", icon: <ChevronRight size={16} />, onClick: () => move(leaf.id, after.id) }] : []),
      { title: "Close", icon: <X size={16} />, onClick: () => ws.closeLeaf(leaf.id) },
    ]);
  };
  const drag = useCardDrag((id, target, at) => {
    if (target !== id) return move(id, target);
    // Held and let go again, without a move. The browser still sends a mouse press for it, which would close the menu.
    const leaf = at.touch && leaves.find((l) => l.id === id);
    if (leaf) setTimeout(() => openMenu(leaf, { clientX: at.x, clientY: at.y }), 60);
  });

  return (
    <>
      <div className="workspace-tab-header-container-inner" data-scroll="x">
        {leaves.map((leaf) => (
          <div
            key={leaf.id}
            className={`workspace-tab-header tappable${leaf.id === activeId ? " is-active mod-active" : ws.panes.includes(leaf.id) ? " is-beside" : ""}`}
            data-drop={leaf.id}
            data-kind="tab"
            onPointerDown={(e) => drag(e, leaf.id)}
            onContextMenu={(e) => {
              // While a finger holds it, letting go opens the menu.
              if (e.nativeEvent.defaultPrevented) return;
              e.preventDefault();
              openMenu(leaf, e);
            }}
            onClick={() => ws.setActiveLeaf(leaf.id)}
            onAuxClick={(e) => e.button === 1 && ws.closeLeaf(leaf.id)}
            title={viewTitle(leaf.path) ?? leaf.path ?? "New tab"}
          >
            <div className="workspace-tab-header-inner">
              <div className="workspace-tab-header-inner-title">{titleOf(leaf)}</div>
              <div
                className="workspace-tab-header-inner-close-button"
                aria-label="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  ws.closeLeaf(leaf.id);
                }}
              >
                <X size={14} />
              </div>
            </div>
          </div>
        ))}
        <button className="clickable-icon workspace-tab-header-new-tab" aria-label="New tab" data-drop={END} data-kind="tab" onClick={() => ws.newTab()}>
          <Plus size={16} />
        </button>
      </div>
      <div className="workspace-tab-header-spacer" data-drop={END} data-kind="tab" />
    </>
  );
}
