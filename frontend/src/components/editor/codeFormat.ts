import { isolateHistory } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { detectCode, detectLanguage, fenced, languageName, tidyCode } from "@/lib/code/detect";
import { editorViews } from "@/lib/plugins/editors";
import { type Block, blockAt, FENCE } from "./codeFence";

/** Turning text into code blocks with the right language: on paste, on leaving a block, and by command. */

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** The code of a block without what a list or quote puts before every line. */
function codeOf(view: EditorView, block: Block) {
  const { doc } = view.state;
  const lines: string[] = [];
  for (let n = block.first.number + 1; n <= block.last.number - (block.closed ? 1 : 0); n++) {
    const { text } = doc.line(n);
    lines.push(text.startsWith(block.prefix) ? text.slice(block.prefix.length) : text);
  }
  return lines.join("\n");
}

const infoOf = (block: Block) => FENCE.exec(block.first.text)?.[3].trim() ?? "";

/** Writes the language after ``` when nothing is there yet. */
function nameLanguage(view: EditorView, at: number) {
  const block = blockAt(view.state, at);
  if (!block || infoOf(block)) return null;
  const found = detectLanguage(codeOf(view, block));
  if (!found) return null;
  const to = block.first.to;
  view.dispatch({ changes: { from: to - (/\s*$/.exec(block.first.text)?.[0].length ?? 0), to, insert: found.id } });
  return found;
}

function paste(view: EditorView, raw: string, editorMode: string | null, notice: (text: string) => void): boolean {
  const { state } = view;
  if (state.readOnly || state.selection.ranges.length > 1) return false;
  const text = raw.replace(/\r\n?/g, "\n");
  const { from, to } = state.selection.main;

  const inside = blockAt(state, from);
  if (inside && from > inside.first.to && !(inside.closed && from >= inside.last.from)) {
    const start = inside.first.from;
    view.dispatch(state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
    nameLanguage(view, start);
    return true;
  }
  if (from < (FRONTMATTER.exec(state.sliceDoc(0, 20_000))?.[0].length ?? 0)) return false;

  const line = state.doc.lineAt(from);
  const before = state.sliceDoc(line.from, from);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  const single = !text.trim().includes("\n");
  if (/^\s*(?:[-*+]|\d+[.)]|>)\s/.test(before) || (single && (before + after).trim())) return false;

  const found = editorMode === "markdown" || editorMode === "plaintext" ? null : detectCode(text);
  // Code editors say which language it is.
  const known = editorMode && !single && !/^(?:markdown|plaintext|text)$/.test(editorMode) ? (EDITOR_MODES[editorMode] ?? editorMode) : null;
  const id = known ?? found?.id;
  if (!id) return false;

  // Two steps, so that undoing once gives the text as it was pasted.
  view.dispatch(state.replaceSelection(text), { userEvent: "input.paste", annotations: isolateHistory.of("full") });
  const start = before.trim() ? from : line.from;
  const insert = `${before.trim() ? "\n" : ""}${fenced(tidyCode(text), id)}\n`;
  const end = from + text.length;
  view.dispatch({
    changes: { from: start, to: end, insert },
    selection: { anchor: start + insert.length },
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
  });
  notice(`Pasted as ${languageName(id)} code. Undo once to keep it as normal text.`);
  return true;
}

const EDITOR_MODES: Record<string, string> = {
  shellscript: "bash",
  javascriptreact: "jsx",
  typescriptreact: "tsx",
  jsonc: "json",
};

function modeOf(data: DataTransfer) {
  try {
    const mode = (JSON.parse(data.getData("vscode-editor-data")) as { mode?: unknown }).mode;
    return typeof mode === "string" && /^[\w#+-]+$/.test(mode) ? mode : null;
  } catch {
    return null;
  }
}

export function codeDetection(options: { on: () => boolean; notice: (text: string) => void }) {
  let plain = 0;
  return [
    EditorView.domEventHandlers({
      keydown(event) {
        // Ctrl+Shift+V pastes without any of this.
        if (event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") plain = Date.now();
        return false;
      },
      paste(event, view) {
        const data = event.clipboardData;
        const asText = Date.now() - plain < 1000;
        plain = 0; // for one paste only
        if (asText || !options.on() || !data || data.files.length > 0) return false;
        const text = data.getData("text/plain");
        if (!text || !paste(view, text, modeOf(data), options.notice)) return false;
        event.preventDefault();
        return true;
      },
    }),
    // Out of a block that was typed: now there is enough to see which language it is.
    EditorView.updateListener.of((update) => {
      if (!options.on() || !update.selectionSet || !update.view.hasFocus) return;
      const { state, view } = update;
      const at = update.startState.selection.main.head;
      const was = blockAt(update.startState, at);
      if (!was || infoOf(was) || at <= was.first.to) return;
      if (!typed.get(view)?.has(was.first.from)) return;
      const start = update.changes.mapPos(was.first.from);
      const now = blockAt(state, state.selection.main.head);
      if (now && now.first.from === start) return;
      queueMicrotask(() => {
        if (view.dom.isConnected && view.state === state) nameLanguage(view, start);
      });
      typed.get(view)!.delete(was.first.from);
    }),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      const starts = new Set([...(typed.get(update.view) ?? [])].map((p) => update.changes.mapPos(p)));
      if (update.transactions.some((tr) => tr.isUserEvent("input"))) {
        const block = blockAt(update.state, update.state.selection.main.head);
        if (block && !infoOf(block)) starts.add(block.first.from);
      }
      typed.set(update.view, starts);
    }),
  ];
}

/** Where the blocks start that were typed in, so that just looking at an old note never changes it. */
const typed = new WeakMap<EditorView, Set<number>>();

/** Command: the selected lines, or the paragraph at the cursor, become a code block. In a block it finds the language. */
export function formatAsCode(view: EditorView): string {
  const { state } = view;
  const { main } = state.selection;
  const block = blockAt(state, main.head) ?? blockAt(state, main.from);
  if (block) {
    const found = detectLanguage(codeOf(view, block));
    const info = infoOf(block);
    if (!found) return info ? `This is a code block already (${languageName(info)}).` : "The language was not recognised. Write its name after the first ```.";
    if (info === found.id) return `This is formatted as ${found.name} already.`;
    const mark = /^.*?[`~]{3,}/.exec(block.first.text)![0].length;
    view.dispatch({ changes: { from: block.first.from + mark, to: block.first.to, insert: found.id }, userEvent: "input" });
    return `Formatted as ${found.name}.`;
  }

  let first = state.doc.lineAt(main.from);
  let last = state.doc.lineAt(main.to);
  if (main.empty) {
    while (first.number > 1 && state.doc.line(first.number - 1).text.trim()) first = state.doc.line(first.number - 1);
    while (last.number < state.doc.lines && state.doc.line(last.number + 1).text.trim()) last = state.doc.line(last.number + 1);
  } else if (last.number > first.number && main.to === last.from) last = state.doc.line(last.number - 1);

  const text = state.sliceDoc(first.from, last.to);
  if (!text.trim()) return "Select the text that is code first.";
  if (/^\s*(?:`{3,}|~{3,})/m.test(text)) return "There is a code block in the selected text already.";
  if (first.from < (FRONTMATTER.exec(state.sliceDoc(0, 20_000))?.[0].length ?? 0)) return "The properties at the top cannot be code.";
  const found = detectLanguage(text);
  const insert = `${fenced(tidyCode(text), found?.id)}${last.number === state.doc.lines ? "\n" : ""}`;
  view.dispatch({ changes: { from: first.from, to: last.to, insert }, selection: { anchor: first.from + insert.length }, scrollIntoView: true, userEvent: "input" });
  return found ? `Formatted as ${found.name}.` : "Formatted as code. The language was not recognised; you can write its name after the first ```.";
}

/** Command: takes the ``` lines away. */
export function codeToText(view: EditorView): string {
  const { state } = view;
  const block = blockAt(state, state.selection.main.head);
  if (!block) return "Put the cursor in a code block first.";
  const { first, last, closed } = block;
  const changes = [{ from: first.from, to: Math.min(first.to + 1, state.doc.length), insert: "" }];
  if (closed) changes.push({ from: Math.max(last.from - 1, changes[0].to), to: last.to, insert: "" });
  view.dispatch({ changes, scrollIntoView: true, userEvent: "delete" });
  return "The code block is normal text now.";
}

export function runInEditor(leafId: string, command: (view: EditorView) => string, notice: (text: string) => void) {
  const view = editorViews.get(leafId);
  if (!view) return;
  notice(command(view));
  view.focus();
}
