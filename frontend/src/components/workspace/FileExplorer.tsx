"use client";

import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  FilePlus,
  PenTool,
  FolderOpen,
  FolderPlus,
  Pencil,
  SortAsc,
  SquareSplitHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { isBoard } from "@/lib/board/file";
import { basename, extension, isMarkdown, isSameOrInside, join, key, parentOf, stem } from "@/lib/vault/paths";
import type { EntryStat } from "@/lib/vault/VaultStore";
import { pluginMenuItems } from "./plugins";
import { useWorkspace } from "./WorkspaceContext";
import { useVaultSnapshot } from "./hooks";

interface TreeNode {
  entry: EntryStat;
  children: TreeNode[];
}

type SortOrder = "name" | "name-desc" | "mtime" | "ctime";

function buildTree(entries: EntryStat[], sort: SortOrder): TreeNode[] {
  const nodes = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];
  for (const entry of [...entries].sort((a, b) => a.path.length - b.path.length)) {
    const node: TreeNode = { entry, children: [] };
    nodes.set(key(entry.path), node);
    const parent = nodes.get(key(parentOf(entry.path)));
    (parent ? parent.children : roots).push(node);
  }
  const compare = (a: TreeNode, b: TreeNode) => {
    if (a.entry.kind !== b.entry.kind) return a.entry.kind === "folder" ? -1 : 1;
    switch (sort) {
      case "name-desc":
        return b.entry.path.localeCompare(a.entry.path, undefined, { numeric: true });
      case "mtime":
        return b.entry.mtime - a.entry.mtime;
      case "ctime":
        return b.entry.ctime - a.entry.ctime;
      default:
        return basename(a.entry.path).localeCompare(basename(b.entry.path), undefined, { numeric: true });
    }
  };
  const sortAll = (list: TreeNode[]) => {
    list.sort(compare);
    list.forEach((n) => sortAll(n.children));
  };
  sortAll(roots);
  return roots;
}

const withSeparator = <T extends object>(items: T[]) => (items.length ? [{ separator: true }, ...items] : []);

export function FileExplorer() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [sort, setSort] = useState<SortOrder>("name");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const uploadFolder = useRef("");

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tree = useMemo(() => buildTree(vault.getVisibleEntries(), sort), [vault, snapshot, sort]);
  const activePath = ws.activeLeaf.path;

  const toggle = (path: string, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const k = key(path);
      if (open ?? !next.has(k)) next.add(k);
      else next.delete(k);
      return next;
    });

  const startUpload = (folder: string) => {
    uploadFolder.current = folder;
    upload.current?.click();
  };

  const move = async (from: string, folder: string) => {
    if (isSameOrInside(folder, from) || key(parentOf(from)) === key(folder)) return;
    await ws.renameTo(from, join(folder, basename(from)));
    if (folder) toggle(folder, true);
  };

  const contextMenu = (e: React.MouseEvent, entry: EntryStat | null) => {
    e.preventDefault();
    e.stopPropagation();
    const folder = entry ? (entry.kind === "folder" ? entry.path : parentOf(entry.path)) : "";
    ws.showMenu(e, [
      ...(entry?.kind === "file"
        ? [{ title: "Open in new tab", icon: <SquareSplitHorizontal size={16} />, onClick: () => ws.openFile(entry.path, { newLeaf: true }) }]
        : []),
      { title: "New note", icon: <FilePlus size={16} />, onClick: () => ws.newNote(folder) },
      { title: "New whiteboard", icon: <PenTool size={16} />, onClick: () => ws.newBoard(folder) },
      { title: "New folder", icon: <FolderPlus size={16} />, onClick: () => ws.newFolder(folder) },
      { title: "Upload attachment", icon: <Upload size={16} />, onClick: () => startUpload(folder) },
      ...(entry
        ? [
            { separator: true },
            { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(entry.path) },
            { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => ws.deleteEntry(entry.path) },
          ]
        : []),
      ...(entry && ws.plugins ? withSeparator(pluginMenuItems(ws.plugins.fileMenu(entry.path, "file-explorer-context-menu"))) : []),
    ]);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const { entry } = node;
    const isFolder = entry.kind === "folder";
    const isOpen = expanded.has(key(entry.path));
    const isActive = activePath !== null && key(activePath) === key(entry.path);
    const name = !isFolder && (isMarkdown(entry.path) || isBoard(entry.path)) ? stem(entry.path) : basename(entry.path);
    const ext = !isFolder && !isMarkdown(entry.path) ? (isBoard(entry.path) ? "board" : extension(entry.path)) : "";

    return (
      <div key={entry.path} className={isFolder ? `tree-item nav-folder${isOpen ? "" : " is-collapsed"}` : "tree-item nav-file"}>
        <div
          className={`tree-item-self ${isFolder ? "nav-folder-title" : "nav-file-title"}${isActive ? " is-active" : ""}${dropTarget === entry.path ? " is-being-dragged-over" : ""}`}
          style={{ paddingInlineStart: 8 + depth * 17 }}
          draggable
          data-path={entry.path}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-vault-path", entry.path);
            e.dataTransfer.setData("text/plain", `[[${vault.linkText(entry.path, "")}]]`);
          }}
          onDragOver={(e) => {
            if (!isFolder) return;
            e.preventDefault();
            setDropTarget(entry.path);
          }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(e) => {
            setDropTarget(null);
            const from = e.dataTransfer.getData("text/x-vault-path");
            if (isFolder && from) {
              e.preventDefault();
              e.stopPropagation();
              void move(from, entry.path);
            }
          }}
          onClick={(e) => (isFolder ? toggle(entry.path) : ws.openFile(entry.path, { newLeaf: e.ctrlKey || e.metaKey }))}
          onAuxClick={(e) => e.button === 1 && !isFolder && ws.openFile(entry.path, { newLeaf: true })}
          onContextMenu={(e) => contextMenu(e, entry)}
        >
          {isFolder && (
            <span className="tree-item-icon collapse-icon">
              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
          )}
          <span className="tree-item-inner">{name}</span>
          {ext && <span className="nav-file-tag">{ext.toUpperCase()}</span>}
        </div>
        {isFolder && isOpen && <div className="tree-item-children">{node.children.map((c) => renderNode(c, depth + 1))}</div>}
      </div>
    );
  };

  const nextSort: Record<SortOrder, SortOrder> = { name: "name-desc", "name-desc": "mtime", mtime: "ctime", ctime: "name" };
  const sortLabel: Record<SortOrder, string> = {
    name: "File name (A to Z)",
    "name-desc": "File name (Z to A)",
    mtime: "Modified time (new to old)",
    ctime: "Created time (new to old)",
  };

  return (
    <div className="file-explorer" onContextMenu={(e) => contextMenu(e, null)}>
      <div className="nav-header">
        <div className="nav-buttons-container">
          <button className="clickable-icon nav-action-button" aria-label="New note" onClick={() => ws.newNote("")}>
            <FilePlus size={18} />
          </button>
          <button className="clickable-icon nav-action-button" aria-label="New folder" onClick={() => ws.newFolder("")}>
            <FolderPlus size={18} />
          </button>
          <button
            className="clickable-icon nav-action-button"
            aria-label={`Change sort order (${sortLabel[sort]})`}
            title={sortLabel[sort]}
            onClick={() => setSort(nextSort[sort])}
          >
            <SortAsc size={18} />
          </button>
          <button className="clickable-icon nav-action-button" aria-label="Collapse all" onClick={() => setExpanded(new Set())}>
            <ChevronsDownUp size={18} />
          </button>
        </div>
      </div>
      <div
        className="nav-files-container"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("text/x-vault-path")) e.preventDefault();
        }}
        onDrop={(e) => {
          const from = e.dataTransfer.getData("text/x-vault-path");
          if (from) {
            e.preventDefault();
            void move(from, "");
          }
        }}
      >
        {tree.length === 0 && vault.loaded && (
          <div className="pane-empty">
            <FolderOpen size={28} />
            <p>No notes yet.</p>
            <button className="mod-cta" onClick={() => ws.newNote("")}>
              Create a note
            </button>
          </div>
        )}
        {tree.map((n) => renderNode(n, 0))}
      </div>
      <input
        ref={upload}
        type="file"
        multiple
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          for (const file of files) {
            try {
              await vault.upload(uploadFolder.current, file);
            } catch (error) {
              ws.notice(`Upload failed: ${(error as Error).message}`);
            }
          }
        }}
      />
    </div>
  );
}
