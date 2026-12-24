"use client";

import { ArrowLeft, ArrowRight, BookOpen, Copy, FilePlus, History, MoreHorizontal, Pencil, PencilLine, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type EditorHandle, MarkdownEditor } from "@/components/editor/MarkdownEditor";
import { api, type RevisionInfo } from "@/lib/api";
import { renderMarkdown } from "@/lib/markdown";
import { Component } from "@/lib/plugins/obsidian";
import { useSettings } from "@/lib/settings";
import { basename, isImage, isMarkdown, join, key, parentOf, stem, validateName } from "@/lib/vault/paths";
import type { EntryStat } from "@/lib/api";
import { useVaultSnapshot } from "./hooks";
import { pluginMenuItems } from "./plugins";
import { Modal } from "./ui";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

export function NoteView({ leaf }: { leaf: Leaf }) {
  const ws = useWorkspace();
  const { vault } = ws;
  useVaultSnapshot(vault);
  const settings = useSettings();
  const path = leaf.path;
  const entry = path ? vault.getEntry(path) : undefined;

  if (!path || !entry) {
    return (
      <div className="workspace-leaf-content" data-type="empty">
        <ViewHeader leaf={leaf} title="New tab" />
        <div className="empty-state">
          <div className="empty-state-container">
            <div className="empty-state-title">{path ? "This file no longer exists" : "No file is open"}</div>
            <div className="empty-state-action-list">
              <div className="empty-state-action" onClick={() => ws.newNote(undefined, {})}>
                Create new note (Ctrl + N)
              </div>
              <div className="empty-state-action" onClick={() => ws.openPrompt("switcher")}>
                Go to file (Ctrl + O)
              </div>
              <div className="empty-state-action" onClick={() => ws.closeLeaf(leaf.id)}>
                Close
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isMarkdown(path)) {
    return (
      <div className="workspace-leaf-content" data-type="file">
        <ViewHeader leaf={leaf} title={basename(path)} />
        <div className="view-content file-view">
          {isImage(path) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={api.files.rawUrl(vault.id, path)} alt={basename(path)} />
          ) : (
            <div className="empty-state-title">
              <a href={api.files.rawUrl(vault.id, path)} target="_blank" rel="noreferrer">
                Open {basename(path)}
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <MarkdownLeaf
      key={leaf.id}
      leaf={leaf}
      path={entry.path}
      livePreview={settings.livePreview}
      readable={settings.readableLineLength}
      inlineTitle={settings.showInlineTitle}
    />
  );
}

function MarkdownLeaf({
  leaf,
  path,
  livePreview,
  readable,
  inlineTitle,
}: {
  leaf: Leaf;
  path: string;
  livePreview: boolean;
  readable: boolean;
  inlineTitle: boolean;
}) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [loaded, setLoaded] = useState<{ path: string; content: string } | null>(null);
  const draft = useRef<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const renderedRef = useRef<HTMLDivElement>(null);
  const editorHandle = useRef<EditorHandle | null>(null);
  /** Text this view saved itself, so the store's echo of it is not taken for an outside change. */
  const ownWrites = useRef(new Set<string>());
  const plugins = ws.plugins;
  const pluginVersion = useSyncExternalStore(plugins?.subscribe ?? noSubscribe, plugins?.getSnapshot ?? zero, zero);

  // Load the note (from the in-memory cache when possible).
  useEffect(() => {
    let cancelled = false;
    vault.read(path).then(
      (content) => {
        if (cancelled) return;
        draft.current = content;
        setLoaded({ path, content });
      },
      (error) => ws.notice(`Could not open ${path}: ${error.message}`),
    );
    return () => {
      cancelled = true;
    };
    // Re-load only when another file is opened in this leaf.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Follow changes made to this note from elsewhere (a plugin, another tab), keeping what is being typed.
  useEffect(() => {
    const ref = vault.on("modify", (e: EntryStat) => {
      if (key(e.path) !== key(path)) return;
      const content = vault.cachedRead(path);
      if (content === undefined || content === draft.current || ownWrites.current.has(content)) return;
      draft.current = content;
      setLoaded({ path, content });
      const view = editorHandle.current?.view;
      if (view && view.state.doc.toString() !== content) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
      }
    });
    return () => vault.offref(ref);
  }, [vault, path]);

  // The editor is re-created when switching back from reading view: give it the latest text.
  useEffect(() => {
    const latest = draft.current;
    setLoaded((current) => (current && latest !== null && current.content !== latest ? { ...current, content: latest } : current));
  }, [leaf.mode]);

  const html = useMemo(() => {
    if (leaf.mode !== "preview" || !loaded) return "";
    return renderMarkdown(loaded.content, path, vault);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaf.mode, loaded, path, vault, snapshot]);

  // Let plugins post-process the rendered note (code block processors, etc.). The rendered block is re-created
  // (keyed by pluginVersion) when plugins change, so they always start from fresh HTML.
  useEffect(() => {
    const el = renderedRef.current;
    if (!el || !plugins || !html || !loaded) return;
    const component = new Component();
    component.load();
    void plugins.app.plugins.postProcess(el, path, loaded.content, component);
    return () => component.unload();
  }, [html, plugins, pluginVersion, path, loaded]);

  const onPreviewClick = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    const link = target.closest<HTMLElement>("a.internal-link");
    if (link) {
      event.preventDefault();
      void ws.openLink(link.dataset.href ?? "", path, event.ctrlKey || event.metaKey);
      return;
    }
    const tag = target.closest<HTMLElement>("a.tag");
    if (tag) {
      event.preventDefault();
      ws.showSearch(`tag:${tag.dataset.tag}`);
      return;
    }
    if (target instanceof HTMLInputElement && target.classList.contains("task-list-item-checkbox")) {
      const boxes = [...(previewRef.current?.querySelectorAll(".task-list-item-checkbox") ?? [])];
      const index = boxes.indexOf(target);
      const updated = toggleTask(draft.current ?? "", index);
      if (updated !== null) {
        draft.current = updated;
        setLoaded({ path, content: updated });
        saves.schedule(path, updated);
      }
    }
  };

  const title = stem(path);

  return (
    <div className="workspace-leaf-content" data-type="markdown" data-mode={leaf.mode}>
      <ViewHeader leaf={leaf} title={title} folder={parentOf(path)} path={path} />
      <div className={`view-content${readable ? " is-readable-line-width" : ""}`}>
        {leaf.mode === "source" ? (
          <div className="markdown-source-view-container">
            {inlineTitle && <InlineTitle path={path} />}
            {loaded && (
              <MarkdownEditor
                path={loaded.path}
                initialContent={loaded.content}
                livePreview={livePreview}
                leafId={leaf.id}
                handle={editorHandle}
                pluginExtensions={plugins?.extensions}
                onChange={(text) => {
                  if (text === draft.current) return;
                  draft.current = text;
                  if (ownWrites.current.size > 50) ownWrites.current.clear();
                  ownWrites.current.add(text);
                  // loaded.path, not path: while another file loads, the editor still shows the old one.
                  saves.schedule(loaded.path, text);
                  plugins?.editorChanged();
                }}
                openLink={(linktext, newLeaf) => void ws.openLink(linktext, path, newLeaf)}
                isResolved={(linktext) => !!vault.getFirstLinkpathDest(linktext, path)}
                linkSuggestions={() =>
                  vault.getFiles().map((f) => ({
                    label: vault.linkText(f.path, path),
                    detail: parentOf(f.path) || undefined,
                  }))
                }
                uploadFiles={async (files) => {
                  const folder = parentOf(path);
                  const links: string[] = [];
                  for (const file of files) {
                    try {
                      const stat = await vault.upload(folder, file);
                      links.push(vault.linkText(stat.path, path));
                    } catch (error) {
                      ws.notice(`Upload failed: ${(error as Error).message}`);
                    }
                  }
                  return links;
                }}
              />
            )}
          </div>
        ) : (
          <div className="markdown-reading-view">
            <div className="markdown-preview-view markdown-rendered" ref={previewRef} onClick={onPreviewClick}>
              {inlineTitle && <div className="inline-title">{title}</div>}
              <div key={pluginVersion} ref={renderedRef} dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The editable note title above the text; renaming it renames the file. */
function InlineTitle({ path }: { path: string }) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);

  const commit = async () => {
    const el = ref.current;
    if (!el) return;
    const name = (el.textContent ?? "").trim();
    if (name === stem(path)) return;
    const problem = validateName(name);
    if (problem) {
      ws.notice(problem);
      el.textContent = stem(path);
      return;
    }
    const ok = await ws.renameTo(path, join(parentOf(path), `${name}.md`));
    if (!ok) el.textContent = stem(path);
  };

  return (
    <div
      ref={ref}
      className="inline-title"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          (e.target as HTMLElement).blur();
          const cm = (e.target as HTMLElement).parentElement?.querySelector<HTMLElement>(".cm-content");
          cm?.focus();
        }
        if (e.key === "Escape") {
          (e.target as HTMLElement).textContent = stem(path);
          (e.target as HTMLElement).blur();
        }
      }}
    >
      {stem(path)}
    </div>
  );
}

const noSubscribe = () => () => {};
const zero = () => 0;

const withSeparator = <T extends object>(items: T[]) => (items.length ? [{ separator: true }, ...items] : []);

function ViewHeader({ leaf, title, folder, path }: { leaf: Leaf; title: string; folder?: string; path?: string }) {
  const ws = useWorkspace();
  const [showHistory, setShowHistory] = useState(false);
  const canBack = leaf.index > 0;
  const canForward = leaf.index < leaf.history.length - 1;

  const more = (e: React.MouseEvent) => {
    if (!path) return;
    ws.showMenu(e, [
      { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(path) },
      { title: "Open version history", icon: <History size={16} />, onClick: () => setShowHistory(true) },
      { title: "Find in vault", icon: <Search size={16} />, onClick: () => ws.showSearch(stem(path)) },
      { title: "Copy file path", icon: <Copy size={16} />, onClick: () => navigator.clipboard.writeText(path) },
      { title: "New note in this folder", icon: <FilePlus size={16} />, onClick: () => ws.newNote(parentOf(path)) },
      ...withSeparator(ws.plugins ? pluginMenuItems(ws.plugins.fileMenu(path, "more-options")) : []),
      { separator: true },
      { title: "Close", icon: <X size={16} />, onClick: () => ws.closeLeaf(leaf.id) },
      { title: "Delete file", icon: <Trash2 size={16} />, danger: true, onClick: () => ws.deleteEntry(path) },
    ]);
  };

  return (
    <div className="view-header">
      <div className="view-header-nav-buttons">
        <button className="clickable-icon" aria-label="Navigate back" disabled={!canBack} onClick={() => ws.navigate(leaf.id, -1)}>
          <ArrowLeft size={18} />
        </button>
        <button className="clickable-icon" aria-label="Navigate forward" disabled={!canForward} onClick={() => ws.navigate(leaf.id, 1)}>
          <ArrowRight size={18} />
        </button>
      </div>
      <div className="view-header-title-container">
        {folder &&
          folder.split("/").map((part, i) => (
            <span key={i} className="view-header-breadcrumb">
              {part}
              <span className="view-header-breadcrumb-separator">/</span>
            </span>
          ))}
        <span className="view-header-title">{title}</span>
      </div>
      <div className="view-actions">
        {path && isMarkdown(path) && (
          <button
            className="clickable-icon view-action"
            aria-label={leaf.mode === "source" ? "Current view: editing. Click to read" : "Current view: reading. Click to edit"}
            onClick={() => ws.setMode(leaf.id, leaf.mode === "source" ? "preview" : "source")}
          >
            {leaf.mode === "source" ? <BookOpen size={18} /> : <PencilLine size={18} />}
          </button>
        )}
        {path && (
          <button className="clickable-icon view-action" aria-label="More options" onClick={more}>
            <MoreHorizontal size={18} />
          </button>
        )}
      </div>
      {showHistory && path && <VersionHistory path={path} onClose={() => setShowHistory(false)} />}
    </div>
  );
}

function VersionHistory({ path, onClose }: { path: string; onClose: () => void }) {
  const ws = useWorkspace();
  const [revisions, setRevisions] = useState<RevisionInfo[] | null>(null);
  const [selected, setSelected] = useState<{ id: string; content: string } | null>(null);

  useEffect(() => {
    api.files.revisions(ws.vault.id, path).then(setRevisions, (e) => ws.notice(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const restore = async () => {
    if (!selected) return;
    if (!(await ws.askConfirm("Restore this version?", "The current content will be kept as a new version.", "Restore"))) return;
    await ws.saves.flush(path);
    await ws.vault.modify(path, selected.content);
    ws.notice("Version restored. Reopen the note to see it.");
    onClose();
  };

  return (
    <Modal title={`Version history: ${stem(path)}`} onClose={onClose} className="mod-history">
      <div className="history-layout">
        <div className="history-list">
          {revisions === null && <div className="pane-empty">Loading…</div>}
          {revisions?.length === 0 && <div className="pane-empty">No earlier versions yet. Versions are kept every 10 minutes while you edit.</div>}
          {revisions?.map((r) => (
            <div
              key={r.id}
              className={`history-item${selected?.id === r.id ? " is-active" : ""}`}
              onClick={async () => {
                const rev = await api.files.revision(ws.vault.id, r.id);
                setSelected({ id: rev.id, content: rev.content });
              }}
            >
              {new Date(r.createdAt).toLocaleString()}
              <span className="history-size">{r.size} chars</span>
            </div>
          ))}
        </div>
        <div className="history-preview">
          {selected ? <pre>{selected.content}</pre> : <div className="pane-empty">Select a version</div>}
        </div>
      </div>
      <div className="modal-button-container">
        <button className="mod-cta" disabled={!selected} onClick={restore}>
          Restore this version
        </button>
      </div>
    </Modal>
  );
}

function toggleTask(source: string, index: number): string | null {
  const lines = source.split("\n");
  let seen = -1;
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    if (fence) continue;
    const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(lines[i]);
    if (m && ++seen === index) {
      lines[i] = m[1] + (m[2] === " " ? "x" : " ") + m[3] + lines[i].slice(m[0].length);
      return lines.join("\n");
    }
  }
  return null;
}
