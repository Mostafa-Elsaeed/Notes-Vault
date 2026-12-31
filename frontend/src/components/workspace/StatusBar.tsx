import { isBoard } from "@/lib/board/file";
import { useVaultSnapshot } from "./hooks";
import { PluginStatusBar } from "./plugins";
import { withPanel } from "./useVaultLayout";
import { useWorkspace } from "./WorkspaceContext";

export function StatusBar() {
  const { vault, activeLeaf, setLayout } = useWorkspace();
  useVaultSnapshot(vault);
  const path = activeLeaf.path;
  const content = path && !isBoard(path) ? vault.cachedRead(path) : undefined;
  const words = content ? (content.match(/[\p{L}\p{N}']+/gu) ?? []).length : 0;
  const backlinks = path ? vault.getBacklinks(path).length : 0;
  return (
    <div className="status-bar">
      <PluginStatusBar />
      {path && content !== undefined && (
        <>
          <div
            className="status-bar-item mod-clickable"
            onClick={() => setLayout((l) => withPanel(l, "backlinks"))}
          >
            {backlinks} backlink{backlinks === 1 ? "" : "s"}
          </div>
          <div className="status-bar-item">{words.toLocaleString()} words</div>
          <div className="status-bar-item">{content.length.toLocaleString()} characters</div>
          <div className="status-bar-item">{activeLeaf.mode === "source" ? "Editing" : "Reading"}</div>
        </>
      )}
    </div>
  );
}
