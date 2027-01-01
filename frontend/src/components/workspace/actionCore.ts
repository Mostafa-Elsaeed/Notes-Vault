import type { Layout, Workspace } from "./WorkspaceContext";

/** What all groups of actions of the workspace work with. */
export interface ActionCore extends Pick<Workspace, "vault" | "saves" | "notice" | "setLayout"> {
  /** As it is drawn. */
  layout: Layout;
  /** As it is by now: actions can come later than the last drawing. */
  layoutNow: () => Layout;
  report: (error: unknown) => void;
}

export const activeOf = (l: Layout) => l.leaves.find((x) => x.id === l.activeId) ?? l.leaves[0];
