// The CodeMirror view open in each tab, so the plugin API can reach the active editor.

import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export const editorViews = new Map<string, EditorView>();

/** Editor extensions that plugins register, which every open editor adds. */
export interface ExtensionSource {
  get(): Extension[];
  subscribe(fn: () => void): () => void;
}
