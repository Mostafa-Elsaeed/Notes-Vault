"use client";

import { ArrowLeft, ArrowRight, BookOpen, Code, Copy, FilePlus, Globe, History, LayoutTemplate, Lock, MoreHorizontal, Pencil, PencilLine, Search, Sparkles, Table2, TOOL_ICONS, Trash2, X } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { formatAsCode, runInEditor } from "@/components/editor/codeFormat";
import { type EditorHandle, MarkdownEditor } from "@/components/editor/MarkdownEditor";
import { insertTable } from "@/components/editor/tables";
import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { api } from "@/lib/api";
import { statusesOf } from "@/lib/tasks/statuses";
import { isWhole, listNames, makeNote, moveToList, tasksIn, writtenAt } from "@/lib/tasks/vault";
import { isHabitList, isList, listCalled, listName, listOfNote } from "@/lib/tasks/lists";
import type { TaskNote } from "@/components/editor/taskHead";
import { tickLine } from "@/lib/tasks/finish";
import { tasksOf, toggleTask } from "@/lib/tasks/lines";
import { isPdf } from "@/lib/cite/place";
import { isBoard } from "@/lib/board/file";
import { renderInline, renderMarkdown } from "@/lib/markdown";
import { notesToChoose } from "@/lib/otherNotes";
import { editsBetween, mergeTexts } from "@/lib/merge";
import { editorViews } from "@/lib/plugins/editors";
import { Component } from "@/lib/plugins/obsidian";
import { useAiStatus } from "@/lib/ai";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { type FeatureId, isAllowed, isOn, type OwnSwitch, turnOwn, useFeature, useFeatures, useHasTasks } from "@/lib/features";
import { shareAround, useShares } from "@/lib/shares";
import { getSettings, useSettings } from "@/lib/settings";
import { type CellsMoved, followCellsElsewhere } from "@/lib/vault/followCells";
import { basename, extension, isImage, isMarkdown, isSound, join, key, parentOf, stem, validateName } from "@/lib/vault/paths";
import type { EntryStat } from "@/lib/api";
import { AiDialog, type AiSource } from "./Ai";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { BoardView } from "./BoardView";
import { EmptyAction } from "./EmptyAction";
import { LockedView } from "./FolderLock";
import { PageView } from "./PageView";
import { PdfView } from "./PdfView";
import { pluginMenuItems } from "./plugins";
import { HabitsPage } from "./HabitsPage";
import { TasksView } from "./TasksView";
import { TemplateBar, useTemplateSample } from "./TemplateBar";
import { saveAsTemplate, useTemplates } from "./TemplateDialogs";
import { fillTemplate } from "@/lib/templates";
import { TemplatesView } from "./TemplatesView";
import { HABITS_TAB, TASKS_TAB, TEMPLATES_TAB, viewsNow, viewTitle } from "@/lib/viewTab";
import { openItems } from "./openMenu";
import { TileActions, tileItems } from "./tiling";
import { useKeyHint } from "./useShortcuts";
import { TimeTravel } from "./TimeTravel";
import { SoundView } from "./Voice";
import { type Leaf, takeJump, useWorkspace } from "./WorkspaceContext";
import { TaskSays, useTaskSays } from "./TaskSays";

export function NoteView({ leaf }: { leaf: Leaf }) {
  const ws = useWorkspace();
  const { vault } = ws;
  useVaultSnapshot(vault);
  const settings = useSettings();
  const path = leaf.path;
  const entry = path ? vault.getEntry(path) : undefined;
  const visible = ws.panes.includes(leaf.id);
  const features = useFeatures();

  if (path === TASKS_TAB) {
    return (
      <div className="workspace-leaf-content" data-type="tasks">
        <ViewHeader leaf={leaf} title="Tasks" />
        {isOn("tasks", features) ? <TasksView tile={leaf.id} /> : <TurnedOff what="The page with all tasks is" own="tasks" safe="The tasks are safe in the notes." />}
      </div>
    );
  }

  if (path === HABITS_TAB) {
    return (
      <div className="workspace-leaf-content" data-type="habits">
        <ViewHeader leaf={leaf} title="Habits" />
        {isOn("habits", features) ? <HabitsPage tile={leaf.id} /> : <TurnedOff what="The page with the habits is" own="habits" safe="The habits are safe in their notes." />}
      </div>
    );
  }

  if (path === TEMPLATES_TAB) {
    return (
      <div className="workspace-leaf-content" data-type="templates">
        <ViewHeader leaf={leaf} title="Templates" />
        {isOn("templates", features) ? <TemplatesView /> : <TurnedOff what="Templates are" safe="They are safe as notes in your vault." />}
      </div>
    );
  }

  if (!path || !entry) {
    return (
      <div className="workspace-leaf-content" data-type="empty">
        <ViewHeader leaf={leaf} title="New tab" />
        <div className="empty-state">
          <div className="empty-state-container">
            <div className="empty-state-title">{path ? "This file no longer exists" : "No file is open"}</div>
            <div className="empty-state-action-list">
              <EmptyAction icon={<TOOL_ICONS.note size={18} />} name="Create new note" command="file-explorer:new-file" onClick={() => ws.newNote(undefined, {})} />
              <EmptyAction icon={<Search size={18} />} name="Go to file" command="switcher:open" onClick={() => ws.openPrompt("switcher")} />
              {viewsNow(features).map(({ path: view, title, feature, command }) => {
                const Icon = TOOL_ICONS[feature];
                return <EmptyAction key={view} icon={<Icon size={18} />} name={title} command={command} onClick={() => ws.openFile(view)} />;
              })}
              <TileActions />
              <EmptyAction icon={<X size={18} />} name="Close" command="workspace:close" onClick={() => ws.closeLeaf(leaf.id)} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (entry.kind === "file" && vault.isClosed(path)) {
    return (
      <div className="workspace-leaf-content" data-type="locked">
        <ViewHeader leaf={leaf} title={isMarkdown(path) || isBoard(path) ? stem(path) : basename(path)} folder={parentOf(path)} />
        <LockedView folder={vault.lockOf(path)!} />
      </div>
    );
  }

  if (isBoard(path) && !isOn("whiteboards", features)) {
    return (
      <div className="workspace-leaf-content" data-type="off">
        <ViewHeader leaf={leaf} title={stem(path)} folder={parentOf(path)} />
        <TurnedOff what="Whiteboards are" safe="This board is safe in your vault." />
      </div>
    );
  }

  if (isBoard(path)) {
    return (
      <div className="workspace-leaf-content" data-type="board">
        {/* No title row: the tab has the name, and the page gets the space. */}
        <BoardView key={path} entry={entry} active={visible} nav={<NavButtons leaf={leaf} />} />
      </div>
    );
  }

  if (/^html?$/.test(extension(path))) {
    return (
      <div className="workspace-leaf-content" data-type="page">
        <ViewHeader leaf={leaf} title={basename(path)} />
        <PageView key={path} leaf={leaf} entry={entry} visible={visible} />
      </div>
    );
  }

  if (isPdf(path)) {
    return (
      <div className="workspace-leaf-content" data-type="pdf">
        <ViewHeader leaf={leaf} title={basename(path)} />
        <PdfView key={path} leaf={leaf} entry={entry} visible={visible} />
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
            <img src={vault.fileUrl(path)} alt={basename(path)} />
          ) : isSound(path) ? (
            <SoundView path={path} />
          ) : (
            <div className="empty-state-title">
              {vault.lockOf(path) ? (
                <button onClick={() => void ws.download(path)}>Download {basename(path)}</button>
              ) : (
              <a href={api.files.rawUrl(vault.id, path)} target="_blank" rel="noreferrer">
                Open {basename(path)}
              </a>
              )}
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

/** @param own What the user can have turned off, and not the admin. */
function TurnedOff({ what, safe, own }: { what: string; safe: string; own?: OwnSwitch }) {
  const isOwn = own !== undefined && isAllowed(own);
  return (
    <div className="empty-state">
      <div className="empty-state-container">
        <div className="empty-state-title">{what} turned off{!isOwn && " on this server"}</div>
        <p>{safe} {isOwn ? "You turned this off for yourself." : "The admin can turn this on again under Settings → Server settings."}</p>
        {isOwn && (
          <button className="mod-cta" onClick={() => turnOwn(own, true)}>
            Turn on
          </button>
        )}
      </div>
    </div>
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
  /** Goes up when another note is loaded, and stays when this one gets another name. */
  const [opened, setOpened] = useState(0);
  const draft = useRef<string | null>(null);
  /** The text that the server has, as far as this view knows: what has changed here is told from it. */
  const known = useRef("");
  const previewRef = useRef<HTMLDivElement>(null);
  const renderedRef = useRef<HTMLDivElement>(null);
  const editorHandle = useRef<EditorHandle | null>(null);
  /** Text this view saved itself, so the store's echo of it is not taken for an outside change. */
  const ownWrites = useRef(new Set<string>());
  const locked = vault.lockOf(path) !== null;
  // Plugins can send what they see anywhere, so they get nothing of a note in a locked folder.
  const plugins = locked ? null : ws.plugins;
  const pluginVersion = useSyncExternalStore(plugins?.subscribe ?? noSubscribe, plugins?.getSnapshot ?? zero, zero);

  /** The open note got another name, which the next render has. Until then, what is typed is already saved under it. */
  const renamed = useRef<{ from: string; to: string } | null>(null);
  useEffect(() => {
    const ref = vault.on("rename", (entry: EntryStat, from: string) => {
      if (key(from) !== key(path) || draft.current === null) return;
      renamed.current = { from, to: entry.path };
      setLoaded({ path: entry.path, content: draft.current });
    });
    return () => vault.offref(ref);
  }, [vault, path]);

  // Load the note (from the in-memory cache when possible).
  useEffect(() => {
    // The same note under another name: the text is here, and may be newer than what is saved.
    const isSame = renamed.current !== null && key(renamed.current.to) === key(path);
    renamed.current = null;
    if (isSame) return;
    let cancelled = false;
    vault.read(path).then(
      (content) => {
        if (cancelled) return;
        // Typed in another tab, or just before the note was moved, and not saved yet.
        const text = saves.peek(path) ?? content;
        known.current = content;
        draft.current = text;
        setLoaded({ path, content: text });
        setOpened((n) => n + 1);
      },
      (error) => ws.notice(`Could not open ${path}: ${error.message}`),
    );
    return () => {
      cancelled = true;
    };
    // Re-load only when another file is opened in this leaf.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Follow changes made to this note from elsewhere (another device, a plugin, another tab), keeping what is being typed.
  useEffect(() => {
    const release = vault.watchEditor(path);
    const ref = vault.on("modify", (e: EntryStat, fromServer?: boolean) => {
      if (key(e.path) !== key(path)) return;
      const content = vault.cachedRead(path);
      const before = draft.current;
      if (content === undefined || before === null) return;
      const base = known.current;
      known.current = content;
      if (content === before || (!fromServer && ownWrites.current.has(content))) return;
      // Changed by something else here, like a plugin. It can change it back to what was typed before.
      if (!fromServer) ownWrites.current.clear();
      const merged = mergeTexts(base, before, content);
      // What waits to be saved was written without this change, and would undo it.
      const waiting = saves.peek(path) === before;
      draft.current = merged;
      setLoaded({ path, content: merged });
      const view = editorHandle.current?.view;
      if (view) {
        // Only what is different, so the cursor stays where it is. Undo is for what was typed here.
        view.dispatch({
          changes: editsBetween(view.state.doc.toString(), merged.replace(/\r\n?/g, "\n")),
          annotations: fromServer ? [Transaction.addToHistory.of(false), Transaction.remote.of(true)] : [],
        });
      }
      if (waiting || merged !== content) saves.schedule(path, merged);
    });
    return () => {
      vault.offref(ref);
      release();
    };
  }, [vault, saves, path]);

  // The editor is re-created when switching back from reading view: give it the latest text.
  useEffect(() => {
    const latest = draft.current;
    setLoaded((current) => (current && latest !== null && current.content !== latest ? { ...current, content: latest } : current));
  }, [leaf.mode]);

  const sample = useTemplateSample(path);
  const tasksOn = useFeature("tasks");
  const hasTasks = useHasTasks();
  // The folder is known a moment after the note, and can be changed.
  useTaskFolders(vault);
  const followElsewhere = async (moved: CellsMoved) => {
    const failed = await followCellsElsewhere(vault, ws.saves, path, moved);
    if (failed.length) ws.notice(`The formulas about this table could not be changed in ${failed.map((f) => `"${stem(f)}"`).join(", ")}.`);
  };
  const canBeTask = hasTasks && !sample && vault.lockOf(path) === null && isList(vault, path);
  const task = useTaskSays(loaded, { isTask: canBeTask, isHabit: canBeTask && isHabitList(listOfNote(vault, path)), isEditing: leaf.mode === "source" });
  const templatesOn = useFeature("templates");
  const { templates, settings: templateFormats } = useTemplates();
  const html = useMemo(() => {
    if (leaf.mode !== "preview" || !loaded) return "";
    return renderMarkdown(sample ? sample(loaded.content) : loaded.content, path, vault);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaf.mode, loaded, path, vault, snapshot, sample]);

  const detectCode = useFeature("codeDetection");
  const tablesOn = useFeature("tables");
  useCodeColors(renderedRef, html, detectCode, pluginVersion);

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

  // Go to a link in this note, the one that a highlight in a page belongs to, or to a task.
  const jump = ws.jump?.leafId === leaf.id && (ws.jump.link || ws.jump.task !== undefined) && key(ws.jump.path) === key(path) ? ws.jump : null;
  useEffect(() => {
    if (!jump || loaded?.path !== path || !takeJump(jump)) return;
    const view = leaf.mode === "source" ? editorHandle.current?.view : null;
    if (view) {
      const text = view.state.doc.toString();
      const line = jump.task === undefined ? undefined : tasksOf(text)[jump.task]?.line;
      const at = jump.link ? text.indexOf(`[[${jump.link}`) : line === undefined ? -1 : view.state.doc.line(line + 1).from;
      if (at < 0) return;
      view.dispatch({ selection: { anchor: view.state.doc.lineAt(at).to }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
    } else {
      const all = (selector: string) => [...(renderedRef.current?.querySelectorAll<HTMLElement>(selector) ?? [])];
      const target = jump.task === undefined ? all("a.internal-link").find((a) => a.dataset.href === jump.link) : all(".task-list-item-checkbox")[jump.task];
      target?.scrollIntoView({ block: "center" });
    }
  }, [jump, loaded, path, leaf.mode]);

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
      const updated = (isOn("tasks") ? tickLine : toggleTask)(draft.current ?? "", index);
      if (updated !== null) {
        draft.current = updated;
        setLoaded({ path, content: updated });
        saves.schedule(path, updated);
      }
    }
  };

  const title = stem(path);
  const historyOn = useFeature("history");
  const travelling = historyOn && loaded?.path === path && ws.noteTool?.kind === "history" && key(ws.noteTool.path) === key(path);

  const restoreVersion = async (content: string) => {
    await saves.flush(path);
    // The restored text may be something typed here earlier: it must still reach the editor.
    ownWrites.current.clear();
    await vault.modify(path, content, { keepRevision: true });
  };

  /** What the first line of a task's note has to know. */
  const taskNote = (): TaskNote => ({
    name: stem(path),
    list: listOfNote(vault, path)!,
    written: writtenAt(vault, path),
    moveTo: (list) =>
      void (async () => {
        await saves.flush(path);
        const meta = vault.getFileCache(path);
        const item = meta && tasksIn(vault, path, meta).find(isWhole);
        if (item) await moveToList(ws, item, knownList(list));
      })().catch((error) => ws.notice((error as Error).message)),
  });
  /** What is written in the note of a habit means the lists of the habits. */
  const ofHabits = () => isHabitList(listOfNote(vault, path));
  const knownList = (list: string) => listCalled(list, listNames(vault, ofHabits()), ofHabits());

  /** "~Home" in a line: the task gets a note in that list, and the line shows it. */
  const toList = (index: number, list: string) => {
    void (async () => {
      await saves.flush(path);
      const meta = vault.getFileCache(path);
      const item = meta && tasksIn(vault, path, meta).find((t) => t.index === index);
      if (!item) return;
      const known = knownList(list);
      await makeNote(ws, item, known);
      ws.notice(`Added to ${listName(known)}.`);
    })().catch((error) => ws.notice((error as Error).message));
  };

  const usingAi = !locked && loaded?.path === path && ws.noteTool?.kind === "ai" && key(ws.noteTool.path) === key(path) && ws.activeLeaf.id === leaf.id;

  const readAiSource = (): AiSource => {
    const view = leaf.mode === "source" ? editorHandle.current?.view : null;
    if (!view) return { note: draft.current ?? "", selection: null };
    const { from, to } = view.state.selection.main;
    const note = view.state.doc.toString();
    return { note, selection: note.slice(from, to).trim() ? { from, to } : null };
  };

  const applyAi = async (source: AiSource, content: string) => {
    await saves.flush(path);
    if (readAiSource().note !== source.note) {
      throw new Error("The note has changed in the meantime, so nothing was saved. Reject this and run it again.");
    }
    await restoreVersion(content);
  };

  return (
    <div className={`workspace-leaf-content${sample ? " is-template" : ""}`} data-type="markdown" data-mode={leaf.mode}>
      <ViewHeader leaf={leaf} title={title} folder={parentOf(path)} path={path} />
      {sample && !travelling && <TemplateBar leaf={leaf} path={path} sample={sample} />}
      {usingAi && <AiDialog path={path} readSource={readAiSource} onApply={applyAi} onClose={() => ws.setNoteTool(null)} />}
      {travelling && (
        <div className={`view-content${readable ? " is-readable-line-width" : ""}`}>
          <TimeTravel
            key={path}
            path={path}
            readCurrent={() => draft.current ?? ""}
            onRestore={restoreVersion}
            onClose={() => ws.setNoteTool(null)}
          />
        </div>
      )}
      {/* Kept while looking at old versions, so the editor's undo history and scroll position survive. */}
      <div className={`view-content${readable ? " is-readable-line-width" : ""}`} style={travelling ? { display: "none" } : undefined}>
        {leaf.mode === "source" ? (
          <div className="markdown-source-view-container">
            {inlineTitle && <InlineTitle path={path} />}
            <TaskSays>{task.says}</TaskSays>
            {loaded && (
              <MarkdownEditor
                opened={opened}
                initialContent={loaded.content}
                livePreview={livePreview}
                leafId={leaf.id}
                handle={editorHandle}
                pluginExtensions={plugins?.extensions}
                onChange={(text) => {
                  task.onText(loaded.path, text);
                  if (text === draft.current?.replace(/\r\n?/g, "\n")) return;
                  draft.current = text;
                  if (ownWrites.current.size > 50) ownWrites.current.clear();
                  ownWrites.current.add(text);
                  // loaded.path, not path: while another file loads, the editor still shows the old one.
                  const moved = renamed.current;
                  saves.schedule(moved && key(moved.from) === key(loaded.path) ? moved.to : loaded.path, text);
                  plugins?.editorChanged();
                }}
                openLink={(linktext, newLeaf) => void ws.openLink(linktext, path, newLeaf)}
                isResolved={(linktext) => !!vault.getFirstLinkpathDest(linktext, path)}
                linkSuggestions={() =>
                  vault.getFiles(getSettings().showHidden).map((f) => ({
                    label: vault.linkText(f.path, path),
                    detail: parentOf(f.path) || undefined,
                  }))
                }
                detectCode={detectCode}
                symbols={tasksOn && !sample ? { lists: () => listNames(vault, ofHabits()).map(listName), statuses: () => (ofHabits() ? [] : statusesOf(vault)), tags: () => vault.getTags().map(([tag]) => tag.replace(/^#/, "")), toList } : undefined}
                task={canBeTask ? taskNote : undefined}
                tables={tablesOn ? { render: (text) => renderInline(text, path, vault), showMenu: ws.showMenu, around: () => ({ path, notes: notesToChoose(vault) }), onMoved: (moved) => void followElsewhere(moved) } : undefined}
                vaultVersion={snapshot}
                toTitle={() => focusTitle(leaf.id)}
                templates={templatesOn ? templates : []}
                readTemplate={async (template) => {
                  await ws.saves.flush(template);
                  return fillTemplate(await vault.refresh(template), title, new Date(), templateFormats);
                }}
                notice={ws.notice}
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
              <TaskSays>{task.says}</TaskSays>
              <div key={pluginVersion} ref={renderedRef} dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Goes from the text to the title above it, with the name selected, ready for another one. */
function focusTitle(leafId: string) {
  const title = editorViews.get(leafId)?.dom.closest(".markdown-source-view-container")?.querySelector<HTMLElement>(".inline-title");
  if (!title) return false;
  title.focus();
  window.getSelection()?.selectAllChildren(title);
  title.scrollIntoView({ block: "nearest" });
  return true;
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
        const text = ref.current?.parentElement?.querySelector<HTMLElement>(".cm-content");
        if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey && text)) {
          e.preventDefault();
          ref.current?.blur();
          text?.focus();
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

function NavButtons({ leaf }: { leaf: Leaf }) {
  const ws = useWorkspace();
  return (
    <div className="view-header-nav-buttons">
      <button className="clickable-icon" aria-label="Navigate back" disabled={leaf.index <= 0} onClick={() => ws.navigate(leaf.id, -1)}>
        <ArrowLeft size={18} />
      </button>
      <button
        className="clickable-icon"
        aria-label="Navigate forward"
        disabled={leaf.index >= leaf.history.length - 1}
        onClick={() => ws.navigate(leaf.id, 1)}
      >
        <ArrowRight size={18} />
      </button>
    </div>
  );
}

function ViewHeader({ leaf, title, folder, path }: { leaf: Leaf; title: string; folder?: string; path?: string }) {
  const ws = useWorkspace();
  const { hint } = useKeyHint();
  const features = useFeatures();
  const on = <T,>(id: FeatureId, item: T) => (isOn(id, features) ? [item] : []);
  const shares = useShares(ws.vault.id);
  const own = path && shares.find((s) => key(s.path) === key(path));
  const locked = !!path && ws.vault.lockOf(path) !== null;
  const around = path && !locked ? shareAround(shares, path) : undefined;
  const shared = isOn("sharing", features) && !!(own || around);
  const aiOff = useAiStatus()?.mode === "off" || locked;

  const view = viewTitle(leaf.path) !== null;
  const close = { title: "Close", icon: <X size={16} />, onClick: () => ws.closeLeaf(leaf.id) };
  const more = (e: React.MouseEvent) => {
    if (!leaf.path) return;
    const places = [...openItems(ws, leaf.path).slice(0, 1), ...tileItems(ws), { separator: true }];
    if (view) return ws.showMenu(e, [...places, close]);
    if (!path) return;
    ws.showMenu(e, [
      ...places,
      { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(path) },
      ...(aiOff || !isMarkdown(path) ? [] : [{ title: "AI…", icon: <Sparkles size={16} />, onClick: () => ws.setNoteTool({ kind: "ai", path }) }]),
      ...(leaf.mode === "source" && isMarkdown(path)
        ? [{ title: "Format as code", icon: <Code size={16} />, onClick: () => runInEditor(leaf.id, formatAsCode, ws.notice) }]
        : []),
      ...(leaf.mode === "source" && isMarkdown(path) ? on("tables", { title: "Insert table", icon: <Table2 size={16} />, onClick: () => {
        const view = editorViews.get(leaf.id);
        if (view) insertTable(view);
      } }) : []),
      ...on("history", { title: "Version history", icon: <History size={16} />, onClick: () => ws.setNoteTool({ kind: "history", path }) }),
      ...(locked
        ? [{ title: "Lock folder now", icon: <Lock size={16} />, onClick: () => void ws.lockFolder(ws.vault.lockOf(path)!) }]
        : on("sharing", { title: own ? "Sharing options…" : "Share to web…", icon: <Globe size={16} />, onClick: () => ws.setNoteTool({ kind: "share", path }) })),
      ...(locked || !isMarkdown(path) ? [] : on("templates", { title: "Save as template…", icon: <LayoutTemplate size={16} />, onClick: () => void saveAsTemplate(ws, path) })),
      { title: "Find in vault", icon: <Search size={16} />, onClick: () => ws.showSearch(stem(path)) },
      { title: "Copy file path", icon: <Copy size={16} />, onClick: () => navigator.clipboard.writeText(path) },
      { title: "New note in this folder", icon: <FilePlus size={16} />, onClick: () => ws.newNote(parentOf(path)) },
      ...withSeparator(ws.plugins && !locked ? pluginMenuItems(ws.plugins.fileMenu(path, "more-options")) : []),
      { separator: true },
      close,
      { title: "Delete file", icon: <Trash2 size={16} />, danger: true, onClick: () => void ws.deleteEntries([path]) },
    ]);
  };

  return (
    <div className="view-header">
      <NavButtons leaf={leaf} />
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
        {path && shared && (
          <button
            className="clickable-icon view-action is-shared"
            aria-label="This note is public. Sharing options"
            title={own || !around ? "This note is public" : `This is public with the folder "${around.path}"`}
            onClick={() => ws.setNoteTool({ kind: "share", path })}
          >
            <Globe size={18} />
          </button>
        )}
        {path && isMarkdown(path) && (
          <button
            className="clickable-icon view-action"
            aria-label={leaf.mode === "source" ? "Current view: editing. Click to read" : "Current view: reading. Click to edit"}
            title={leaf.mode === "source" ? `Read${hint("view:read")}` : `Edit${hint("view:edit")}`}
            onClick={() => ws.setMode(leaf.id, leaf.mode === "source" ? "preview" : "source")}
          >
            {leaf.mode === "source" ? <BookOpen size={18} /> : <PencilLine size={18} />}
          </button>
        )}
        {(path || view) && (
          <button className="clickable-icon view-action" aria-label="More options" onClick={more}>
            <MoreHorizontal size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
