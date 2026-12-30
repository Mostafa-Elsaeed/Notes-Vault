"use client";

import {
  AudioLines,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus,
  FolderInput,
  Globe,
  History, LayoutTemplate,
  KeyRound,
  Lock,
  LockOpen,
  PenTool,
  FolderOpen,
  FolderPlus,
  Pencil,
  Shapes,
  SortAsc,
  Square,
  SquareCheck,
  Trash2,
  Upload,
  X,
} from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { isIcon, NamedIcon } from "@/components/ui/icons";
import { isBoard } from "@/lib/board/file";
import { type FeatureId, isOn, useFeatures } from "@/lib/features";
import { isPdf } from "@/lib/cite/place";
import { inkPath } from "@/lib/pdf/files";
import { useShares } from "@/lib/shares";
import { updateSettings, useSettings } from "@/lib/settings";
import { basename, extension, isHidden, isMarkdown, isSameOrInside, isSound, key, parentOf, stem } from "@/lib/vault/paths";
import type { EntryStat } from "@/lib/vault/VaultStore";
import { useVoiceStatus } from "@/lib/voice/jobs";
import { FolderIconPicker, useFolderIcons } from "./FolderIcon";
import { pluginMenuItems } from "./plugins";
import { transcribeFile } from "./Voice";
import { saveAsTemplate } from "./TemplateDialogs";
import { hideItems } from "./FolderSettings";
import { openItems } from "./openMenu";
import { useWorkspace } from "./WorkspaceContext";
import { useVaultSnapshot } from "./hooks";
import { useSelection } from "./useSelection";
import { useKeyHint } from "./useShortcuts";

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

const LONG_PRESS = 450;

/** What is being dragged from this list: paths, one in each line. */
const DRAGGED = "text/x-vault-path";
const draggedPaths = (data: DataTransfer) => data.getData(DRAGGED).split("\n").filter(Boolean);

const withSeparator = <T extends object>(items: T[]) => (items.length ? [{ separator: true }, ...items] : []);

export function FileExplorer() {
  const ws = useWorkspace();
  const voiceOn = useVoiceStatus()?.enabled;
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const { showHidden } = useSettings();
  const { hint } = useKeyHint();
  const [sort, setSort] = useState<SortOrder>("name");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const uploadFolder = useRef("");

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tree = useMemo(() => buildTree(vault.getVisibleEntries(showHidden), sort), [vault, snapshot, sort, showHidden]);
  const activePath = ws.activeLeaf.path;

  const toggle = (path: string, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const k = key(path);
      if (open ?? !next.has(k)) next.add(k);
      else next.delete(k);
      return next;
    });

  const features = useFeatures();
  const iconsOn = isOn("folderIcons", features);
  const iconOf = useFolderIcons(vault);
  /** The folder that gets an icon now. */
  const [iconFor, setIconFor] = useState<string | null>(null);
  const shares = useShares(vault.id);
  const startUpload = (folder: string) => {
    uploadFolder.current = folder;
    upload.current?.click();
  };

  /** What can be seen in the list, from top to bottom. */
  const rows = () => {
    const walk = (nodes: TreeNode[]): string[] =>
      nodes.flatMap(({ entry, children }) => [entry.path, ...(entry.kind === "folder" && expanded.has(key(entry.path)) && !vault.isClosed(entry.path) ? walk(children) : [])]);
    return walk(tree);
  };
  const selection = useSelection(vault, rows);
  const list = useRef<HTMLDivElement>(null);
  /** Dragging one of the picked ones takes all of them along. */
  const together = (path: string) => (selection.has(path) ? selection.paths : [path]);
  const moveSelected = async () => {
    if (await ws.moveEntries(selection.paths)) selection.clear();
  };
  const deleteSelected = async () => {
    if (await ws.deleteEntries(selection.paths)) selection.clear();
  };
  const selectedItems = () => [
    { title: "Move to…", icon: <FolderInput size={16} />, onClick: () => void moveSelected() },
    { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void deleteSelected() },
    { separator: true },
    { title: "Clear selection", icon: <X size={16} />, onClick: selection.clear },
  ];
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!selection.active || (e.target as Element).closest("input, button")) return;
    if (e.key === "Escape") selection.clear();
    else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) void deleteSelected();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const move = async (data: DataTransfer, folder: string) => {
    const paths = draggedPaths(data);
    if (!paths.length || isSameOrInside(folder, paths[0])) return;
    if ((await ws.moveInto(paths, folder)) && paths.length > 1) selection.clear();
    if (folder) toggle(folder, true);
  };

  // ---------- long press: the same menu for fingers and pens ----------

  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  /** The press has opened the menu, so letting go must not also open the file. */
  const pressed = useRef(false);
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => endPress, []);

  const longPress = (entry: EntryStat) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const touch = e.pointerType !== "mouse";
      // Some browsers start dragging on a long press, others show the menu: with a finger it is always the menu.
      e.currentTarget.draggable = !touch;
      endPress();
      pressed.current = false;
      if (!touch || !e.isPrimary) return;
      const { clientX: x, clientY: y } = e;
      press.current = {
        x,
        y,
        timer: setTimeout(() => {
          press.current = null;
          pressed.current = true;
          navigator.vibrate?.(10);
          openMenu({ clientX: x, clientY: y }, entry);
        }, LONG_PRESS),
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) endPress();
    },
    onPointerUp: endPress,
    onPointerCancel: endPress,
    // Otherwise the browser follows up with a click, which would close the menu again.
    onTouchEnd: (e: React.TouchEvent) => pressed.current && e.cancelable && e.preventDefault(),
  });

  /** Whiteboards, and PDFs that are written on, can be saved as a PDF. */
  const asPdf = (path: string) => !vault.isClosed(path) && (isBoard(path) || (isPdf(path) && vault.exists(inkPath(path))));

  const contextMenu = (e: React.MouseEvent, entry: EntryStat | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (pressed.current) return; // open already
    if (press.current) pressed.current = true;
    endPress();
    openMenu(e, entry);
  };

  const on = <T,>(id: FeatureId, item: T) => (isOn(id, features) ? [item] : []);

  const lockItems = (folder: string) => {
    const icon = { add: <Lock size={16} />, unlock: <LockOpen size={16} />, change: <KeyRound size={16} />, remove: <LockOpen size={16} /> };
    const ask = (kind: keyof typeof icon, title: string) => ({ title, icon: icon[kind], onClick: () => ws.setFolderLock({ kind, folder }) });
    if (vault.canLock(folder)) return on("lockedFolders", ask("add", "Lock with passphrase…"));
    if (vault.lockOf(folder) !== folder) return [];
    if (vault.isClosed(folder)) return [ask("unlock", "Unlock…")];
    return [
      { title: "Lock now", icon: <Lock size={16} />, onClick: () => void ws.lockFolder(folder) },
      ask("change", "Change passphrase…"),
      ask("remove", "Remove lock…"),
    ];
  };

  const isShared = (path: string) => isOn("sharing", features) && shares.some((s) => key(s.path) === key(path));

  const openMenu = (at: { clientX: number; clientY: number }, entry: EntryStat | null) => {
    const folder = entry ? (entry.kind === "folder" ? entry.path : parentOf(entry.path)) : "";
    const closed = entry !== null && vault.isClosed(entry.path);
    const locked = entry !== null && vault.lockOf(entry.path) !== null;
    const note = entry?.kind === "file" && isMarkdown(entry.path);
    if (entry && selection.paths.length > 1 && selection.has(entry.path)) return ws.showMenu(at, selectedItems(), `${selection.paths.length} selected`);
    ws.showMenu(at, [
      ...(entry?.kind === "file"
        ? openItems(ws, entry.path)
        : []),
      ...((note || entry?.kind === "folder") && !locked && !isHidden(entry.path)
        ? on("sharing", { title: isShared(entry.path) ? "Sharing options…" : "Share to web…", icon: <Globe size={16} />, onClick: () => ws.setNoteTool({ kind: "share", path: entry.path }) })
        : []),
      ...(note && isOn("history", features)
        ? [
            {
              title: "Version history",
              icon: <History size={16} />,
              onClick: () => {
                ws.openFile(entry.path);
                ws.setNoteTool({ kind: "history", path: entry.path });
              },
            },
          ]
        : []),
      ...(entry?.kind === "file" && isSound(entry.path) && !locked && voiceOn
        ? [{ title: "Transcribe…", icon: <AudioLines size={16} />, onClick: () => transcribeFile(entry.path) }]
        : []),
      ...(entry?.kind === "file"
        ? [{ title: "Download", icon: <Download size={16} />, onClick: () => void ws.download(entry.path) }, ...(asPdf(entry.path) ? ws.pdfItems(entry.path) : [])]
        : closed
          ? []
          : [
              { title: "New note", icon: <FilePlus size={16} />, onClick: () => ws.newNote(folder) },
              ...on("whiteboards", { title: "New whiteboard", icon: <PenTool size={16} />, onClick: () => ws.newBoard(folder) }),
              { title: "New folder", icon: <FolderPlus size={16} />, onClick: () => ws.newFolder(folder) },
              { title: "Upload attachment", icon: <Upload size={16} />, onClick: () => startUpload(folder) },
            ]),
      ...(entry?.kind === "folder" ? withSeparator(lockItems(entry.path)) : []),
      ...(entry
        ? [
            { separator: true },
            { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(entry.path) },
            ...hideItems(ws, entry.path),
            ...(entry.kind === "folder" && !closed ? on("folderIcons", { title: "Icon…", icon: <Shapes size={16} />, onClick: () => setIconFor(entry.path) }) : []),
            ...(entry.kind === "file" ? [{ title: "Make a copy", icon: <Copy size={16} />, onClick: () => void ws.copyEntry(entry.path) }] : []),
            ...(note && !locked ? on("templates", { title: "Save as template…", icon: <LayoutTemplate size={16} />, onClick: () => void saveAsTemplate(ws, entry.path) }) : []),
            { title: "Select", icon: <SquareCheck size={16} />, onClick: () => selection.start(entry.path) },
            { title: "Move to…", icon: <FolderInput size={16} />, onClick: () => void ws.moveEntries([entry.path]) },
            { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void ws.deleteEntries([entry.path]) },
          ]
        : []),
      ...(entry && !locked && ws.plugins ? withSeparator(pluginMenuItems(ws.plugins.fileMenu(entry.path, "file-explorer-context-menu"))) : []),
    ], entry ? basename(entry.path) : undefined);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const { entry } = node;
    const isFolder = entry.kind === "folder";
    const closed = isFolder && vault.isClosed(entry.path);
    const isLock = isFolder && vault.lockOf(entry.path) === entry.path;
    const isOpen = expanded.has(key(entry.path)) && !closed;
    const isActive = activePath !== null && key(activePath) === key(entry.path);
    const icon = isFolder && iconsOn ? iconOf(entry.path) : undefined;
    const name = !isFolder && (isMarkdown(entry.path) || isBoard(entry.path)) ? stem(entry.path) : basename(entry.path);
    const ext = !isFolder && !isMarkdown(entry.path) ? (isBoard(entry.path) ? "board" : extension(entry.path)) : "";

    return (
      <div key={entry.path} className={isFolder ? `tree-item nav-folder${isOpen ? "" : " is-collapsed"}` : "tree-item nav-file"}>
        <div
          className={`tree-item-self ${isFolder ? "nav-folder-title" : "nav-file-title"}${isActive ? " is-active" : ""}${selection.has(entry.path) ? " is-selected" : ""}${dropTarget === entry.path ? " is-being-dragged-over" : ""}${isHidden(entry.path) ? " is-hidden-entry" : ""}`}
          style={{ paddingInlineStart: 8 + depth * 17 }}
          draggable
          {...longPress(entry)}
          data-path={entry.path}
          onDragStart={(e) => {
            const paths = together(entry.path);
            e.dataTransfer.setData(DRAGGED, paths.join("\n"));
            e.dataTransfer.setData("text/plain", paths.map((p) => `[[${vault.linkText(p, "")}]]`).join("\n"));
          }}
          onDragOver={(e) => {
            if (!isFolder) return;
            e.preventDefault();
            setDropTarget(entry.path);
          }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(e) => {
            setDropTarget(null);
            if (isFolder && draggedPaths(e.dataTransfer).length) {
              e.preventDefault();
              e.stopPropagation();
              void move(e.dataTransfer, entry.path);
            }
          }}
          onClick={(e) => {
            if (pressed.current) return void (pressed.current = false);
            if (selection.click(e, entry.path)) return list.current?.focus({ preventScroll: true });
            if (closed) {
              toggle(entry.path, true);
              return ws.setFolderLock({ kind: "unlock", folder: entry.path });
            }
            return isFolder ? toggle(entry.path) : ws.openFile(entry.path);
          }}
          // Shift+click would mark the names between the two as text.
          onMouseDown={(e) => e.shiftKey && e.preventDefault()}
          onAuxClick={(e) => e.button === 1 && !isFolder && ws.openFile(entry.path, { newLeaf: true })}
          onContextMenu={(e) => contextMenu(e, entry)}
        >
          {selection.picking && <span className="tree-item-pick">{selection.has(entry.path) ? <SquareCheck size={16} /> : <Square size={16} />}</span>}
          {isFolder && (
            <span
              className="tree-item-icon collapse-icon"
              // While files are picked, a click on the name picks the folder, and the arrow still opens it.
              onClick={(e) => {
                if (!selection.active || closed) return;
                e.stopPropagation();
                toggle(entry.path);
              }}
            >
              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
          )}
          {isIcon(icon) && (
            <span className="nav-folder-icon">
              <NamedIcon name={icon} size={15} />
            </span>
          )}
          <span className="tree-item-inner">{name}</span>
          {isFolder && isShared(entry.path) && (
            <span className="nav-folder-lock" title="This folder is public">
              <Globe size={13} />
            </span>
          )}
          {isLock && (
            <span className="nav-folder-lock" title={closed ? "Locked" : "Encrypted, open now"}>
              {closed ? <Lock size={13} /> : <LockOpen size={13} />}
            </span>
          )}
          {ext && <span className="nav-file-tag">{ext.toUpperCase()}</span>}
        </div>
        {isFolder && iconFor === entry.path && <FolderIconPicker path={entry.path} icon={icon} onClose={() => setIconFor(null)} />}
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
        {selection.active && (
          <div className="nav-selection" role="toolbar" aria-label="Selected files">
            <button className="clickable-icon" aria-label="Clear selection" title="Clear selection (Escape)" onClick={selection.clear}>
              <X size={18} />
            </button>
            <span aria-live="polite">{selection.paths.length} selected</span>
            <button className="clickable-icon" aria-label="Move selected files" title="Move to…" disabled={!selection.paths.length} onClick={() => void moveSelected()}>
              <FolderInput size={18} />
            </button>
            <button className="clickable-icon" aria-label="Delete selected files" title="Delete" disabled={!selection.paths.length} onClick={() => void deleteSelected()}>
              <Trash2 size={18} />
            </button>
          </div>
        )}
        <div className="nav-buttons-container" hidden={selection.active}>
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
          <button
            className={`clickable-icon nav-action-button${showHidden ? " is-active" : ""}`}
            aria-label="Show hidden folders"
            aria-pressed={showHidden}
            title={`${showHidden ? "Hide" : "Show"} hidden folders${hint("file-explorer:toggle-hidden")}`}
            onClick={() => updateSettings({ showHidden: !showHidden })}
          >
            {showHidden ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
          <button className="clickable-icon nav-action-button" aria-label="Collapse all" onClick={() => setExpanded(new Set())}>
            <ChevronsDownUp size={18} />
          </button>
        </div>
      </div>
      <div
        className="nav-files-container"
        ref={list}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DRAGGED)) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!draggedPaths(e.dataTransfer).length) return;
          e.preventDefault();
          void move(e.dataTransfer, "");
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
