"use client";

// The ways to open a note, or a page such as the tasks, besides showing it in the tab that is open.

import { Columns2, SquareSplitHorizontal, TOOL_ICONS } from "@/components/ui/appIcons";
import { isOn } from "@/lib/features";
import { viewTitle } from "@/lib/viewTab";
import type { MenuItem } from "./ui";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

export const openItems = (ws: Workspace, path: string): MenuItem[] => [
  { title: "Open in new tab", icon: <SquareSplitHorizontal size={16} />, onClick: () => ws.openFile(path, { newLeaf: true }) },
  ...(isOn("split") || isOn("tiling") ? [{ title: "Open beside", icon: <Columns2 size={16} />, onClick: () => ws.openBeside(path, ws.activeLeaf.id) }] : []),
];

/** The icon in a bar that opens a page. As with a note, Ctrl or the middle button opens it in a new tab. */
export function ViewRibbonButton({ path, icon, command, onOpen }: { path: string; icon: "tasks" | "habits" | "templates"; command: string; onOpen?: () => void }) {
  const ws = useWorkspace();
  const { hint } = useKeyHint();
  const Icon = TOOL_ICONS[icon];
  const title = viewTitle(path)!;
  const open = (newLeaf: boolean) => {
    onOpen?.();
    ws.openFile(path, { newLeaf });
  };
  return (
    <button
      className="clickable-icon side-dock-ribbon-action"
      aria-label={title}
      title={`${title}${hint(command)}`}
      onClick={(e) => open(e.ctrlKey || e.metaKey)}
      onAuxClick={(e) => e.button === 1 && open(true)}
    >
      <Icon size={18} />
    </button>
  );
}
