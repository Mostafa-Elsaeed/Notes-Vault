"use client";

import { autocompletion, closeBrackets, closeBracketsKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { livePreview } from "./livePreview";

const highlight = HighlightStyle.define([
  { tag: t.heading, class: "cm-header" },
  { tag: t.strong, class: "cm-strong" },
  { tag: t.emphasis, class: "cm-em" },
  { tag: t.strikethrough, class: "cm-strikethrough" },
  { tag: t.link, class: "cm-link" },
  { tag: t.url, class: "cm-url" },
  { tag: t.monospace, class: "cm-inline-code" },
  { tag: t.quote, class: "cm-quote" },
  { tag: t.processingInstruction, class: "cm-formatting" },
  { tag: t.keyword, class: "cm-keyword" },
  { tag: t.string, class: "cm-string" },
  { tag: t.comment, class: "cm-comment" },
  { tag: [t.number, t.bool, t.atom], class: "cm-number" },
  { tag: [t.function(t.variableName), t.definition(t.variableName)], class: "cm-def" },
  { tag: [t.typeName, t.className], class: "cm-type" },
  { tag: t.propertyName, class: "cm-property" },
  { tag: t.operator, class: "cm-operator" },
  { tag: t.meta, class: "cm-meta" },
]);

export interface EditorHandle {
  view: EditorView | null;
}

interface Props {
  /** Changing the path loads a new document (and a fresh undo history). */
  path: string;
  initialContent: string;
  livePreview: boolean;
  onChange: (content: string) => void;
  openLink: (linktext: string, newLeaf: boolean) => void;
  isResolved: (linktext: string) => boolean;
  linkSuggestions: () => { label: string; detail?: string }[];
  uploadFiles: (files: File[]) => Promise<string[]>;
  handle?: React.RefObject<EditorHandle | null>;
}

export function MarkdownEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const previewMode = useRef(new Compartment());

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
    return () => {
      editor.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open another file in the same editor.
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.setState(createState(latest.current.initialContent));
    editor.scrollDOM.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.path]);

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

  useEffect(() => {
    view.current?.dispatch({
      effects: previewMode.current.reconfigure(props.livePreview ? livePreviewExtension() : []),
    });
  }, [props.livePreview]);

  function livePreviewExtension() {
    return livePreview({
      openLink: (l, n) => latest.current.openLink(l, n),
      isResolved: (l) => latest.current.isResolved(l),
    });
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
        apply: closed ? s.label : `${s.label}]]`,
      })),
      validFor: /^[^\]\n|#]*$/,
    };
  }

  function createState(doc: string) {
    return EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        closeBrackets(),
        search({ top: true }),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        EditorState.allowMultipleSelections.of(true),
        markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true }),
        syntaxHighlighting(highlight),
        autocompletion({ override: [wikilinkCompletion], icons: false }),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        placeholder("Start writingâ€¦"),
        previewMode.current.of(latest.current.livePreview ? livePreviewExtension() : []),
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
