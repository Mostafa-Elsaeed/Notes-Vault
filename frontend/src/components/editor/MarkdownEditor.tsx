"use client";

import { autocompletion, closeBrackets, closeBracketsKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { highlightStyle } from "@/lib/code/style";
import { editorViews, type ExtensionSource } from "@/lib/plugins/editors";
import { codeFence } from "./codeFence";
import { codeDetection } from "./codeFormat";
import { livePreview } from "./livePreview";
import { placeholders } from "./placeholders";
import { othersChanged, type TableOptions, tableEditing } from "./tables";
import { symbolCompletion, type TaskSymbols, taskSymbols } from "./taskSymbols";
import { startIn, taskHead, taskHeadLook, type TaskNote } from "./taskHead";
import { templateCompletion } from "./templateCompletion";
import type { Template } from "@/lib/templates";

export interface EditorHandle {
  view: EditorView | null;
}

interface Props {
  /** Changing the path loads a new document (and a fresh undo history). */
  /** Another number for another note. */
  opened: number;
  initialContent: string;
  livePreview: boolean;
  onChange: (content: string) => void;
  openLink: (linktext: string, newLeaf: boolean) => void;
  isResolved: (linktext: string) => boolean;
  linkSuggestions: () => { label: string; detail?: string }[];
  /** Goes to the title above the text; false when there is none. */
  toTitle?: () => boolean;
  /** Those that can be inserted with "#", and the text of one, filled in. */
  templates: Template[];
  readTemplate: (path: string) => Promise<string>;
  /** The symbols of tasks, in the lines with a box. */
  symbols?: TaskSymbols;
  /** The note is in the folder with tasks, and can be one. */
  task?: () => TaskNote;
  /** Shows tables as tables; without it they are text. */
  tables?: Omit<TableOptions, "openLink">;
  /** Is another one after each change in the vault. */
  vaultVersion?: unknown;
  uploadFiles: (files: File[]) => Promise<string[]>;
  /** Recognise pasted code and the language of code blocks. */
  detectCode?: boolean;
  notice?: (message: string) => void;
  handle?: React.RefObject<EditorHandle | null>;
  /** The tab this editor is in, so plugins can find the active editor. */
  leafId?: string;
  /** Extensions added by plugins. */
  pluginExtensions?: ExtensionSource;
}

/** A broken plugin extension should not take the editor down with it. */
function pluginExtensionsSafe(source: ExtensionSource): Extension[] {
  try {
    const list = source.get();
    EditorState.create({ extensions: list });
    return list;
  } catch (error) {
    console.error("A plugin's editor extension could not be used", error);
    return [];
  }
}

export function MarkdownEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const hasTables = !!props.tables;
  const canBeTask = !!props.task;
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const previewMode = useRef(new Compartment());
  const pluginMode = useRef(new Compartment());

  useEffect(() => {
    latest.current = props;
  });

  // Create the editor once.
  useEffect(() => {
    const current = latest.current;
    const editor = new EditorView({
      parent: host.current!,
      state: createState(current.initialContent),
    });
    view.current = editor;
    if (current.handle) current.handle.current = { view: editor };
    const leafId = current.leafId;
    if (leafId) editorViews.set(leafId, editor);
    return () => {
      if (leafId && editorViews.get(leafId) === editor) editorViews.delete(leafId);
      editor.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open another file in the same editor.
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    // Not when the same note gets another name: the cursor and what can be undone stay then.
    editor.setState(createState(latest.current.initialContent));
    editor.scrollDOM.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.opened]);

  // "Jump to heading" from the outline pane targets the editor of the active tab.
  useEffect(() => {
    const onGoto = (event: Event) => {
      const editor = view.current;
      if (!editor || !editor.dom.closest(".workspace-leaf.mod-active")) return;
      const number = Math.min((event as CustomEvent<{ line: number }>).detail.line + 1, editor.state.doc.lines);
      const line = editor.state.doc.line(number);
      editor.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start" }) });
      editor.focus();
    };
    window.addEventListener("notesvault:goto-line", onGoto);
    return () => window.removeEventListener("notesvault:goto-line", onGoto);
  }, []);

  // Plugins can add or remove editor extensions at any time.
  useEffect(() => {
    const source = props.pluginExtensions;
    if (!source) {
      // The note was moved into a locked folder, where plugins see nothing.
      view.current?.dispatch({ effects: pluginMode.current.reconfigure([]) });
      return;
    }
    const apply = () => view.current?.dispatch({ effects: pluginMode.current.reconfigure(pluginExtensionsSafe(source)) });
    apply();
    return source.subscribe(apply);
  }, [props.pluginExtensions]);

  useEffect(() => {
    view.current?.dispatch({
      effects: previewMode.current.reconfigure(props.livePreview ? livePreviewExtension() : []),
    });
  }, [props.livePreview, hasTables, canBeTask]);

  useEffect(() => view.current?.dispatch({ effects: othersChanged.of(null) }), [props.vaultVersion]);

  function livePreviewExtension() {
    const openLink = (l: string, n: boolean) => latest.current.openLink(l, n);
    const preview = livePreview({ openLink, isResolved: (l) => latest.current.isResolved(l) });
    const head = latest.current.task ? taskHeadLook : [];
    if (!latest.current.tables) return [preview, head];
    return [preview, head, tableEditing({ openLink, render: (text) => latest.current.tables?.render(text) ?? "", around: () => latest.current.tables?.around?.() ?? {}, onMoved: (moved) => latest.current.tables?.onMoved?.(moved), showMenu: (...menu) => latest.current.tables?.showMenu(...menu), notice: (message) => latest.current.notice?.(message) })];
  }

  function wikilinkCompletion(context: CompletionContext) {
    const match = context.matchBefore(/\[\[[^\]\n|#]*/);
    if (!match) return null;
    const closed = context.state.sliceDoc(context.pos, context.pos + 2) === "]]";
    return {
      from: match.from + 2,
      options: latest.current.linkSuggestions().map((s) => ({
        label: s.label,
        detail: s.detail,
        type: "text",
        // What is typed next belongs after the link, also when its end was there already.
        apply: (view: EditorView, _: unknown, from: number, to: number) => {
          const insert = `${s.label}]]`;
          view.dispatch({ changes: { from, to: closed ? to + 2 : to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.complete" });
        },
      })),
      validFor: /^[^\]\n|#]*$/,
    };
  }

  const templateSource = templateCompletion({
    templates: () => latest.current.templates,
    read: (path) => latest.current.readTemplate(path),
    notice: (message) => latest.current.notice?.(message),
  });

  /** Only when there is no indent that Shift+Tab could take back. */
  function leaveToTitle({ state }: EditorView) {
    const { from, to, empty } = state.selection.main;
    const indented = /^[ \t]/.test(state.doc.lineAt(from).text);
    if (!empty && state.doc.lineAt(from).number !== state.doc.lineAt(to).number) return false;
    return !indented && (latest.current.toTitle?.() ?? false);
  }

  function createState(doc: string) {
    return EditorState.create({
      doc,
      selection: { anchor: latest.current.task ? startIn(doc) : 0 },
      extensions: [
        history(),
        drawSelection(),
        closeBrackets(),
        search({ top: true }),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        EditorState.allowMultipleSelections.of(true),
        markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true }),
        syntaxHighlighting(highlightStyle),
        autocompletion({ override: [wikilinkCompletion, symbolCompletion(() => latest.current.symbols, () => !!latest.current.task), templateSource], icons: false }),
        codeDetection({ on: () => latest.current.detectCode ?? false, notice: (text) => latest.current.notice?.(text) }),
        codeFence,
        taskSymbols(() => latest.current.symbols, () => !!latest.current.task),
        taskHead(() => latest.current.task?.()),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, { key: "Shift-Tab", run: leaveToTitle }, indentWithTab]),
        placeholder("Start writing…"),
        placeholders,
        previewMode.current.of(latest.current.livePreview ? livePreviewExtension() : []),
        pluginMode.current.of(latest.current.pluginExtensions ? pluginExtensionsSafe(latest.current.pluginExtensions) : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) latest.current.onChange(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({
          paste: (event, editor) => insertUploads(event.clipboardData?.files, editor, event),
          drop: (event, editor) => insertUploads(event.dataTransfer?.files, editor, event),
        }),
      ],
    });
  }

  function insertUploads(list: FileList | undefined, editor: EditorView, event: Event) {
    const files = [...(list ?? [])];
    if (files.length === 0) return false;
    event.preventDefault();
    const at = editor.state.selection.main.head;
    latest.current.uploadFiles(files).then((links) => {
      const text = links.map((l) => `![[${l}]]`).join("\n");
      editor.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
    });
    return true;
  }

  return <div className="markdown-source-view" ref={host} />;
}
