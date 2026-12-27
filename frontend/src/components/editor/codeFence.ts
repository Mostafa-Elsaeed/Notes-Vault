import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, type Line, Prec, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

/** Ways into and out of a ``` code block, for people with and without a keyboard. */

export const FENCE = /^([\s>]*(?:(?:[-*+]|\d+[.)])\s+)*[\s>]*)(`{3,}|~{3,})(.*)$/;

export interface Block {
  first: Line;
  last: Line;
  closed: boolean;
  /** What the lines of the block start with, in a list or a quote. */
  prefix: string;
  fence: string;
}

export function blockAt(state: EditorState, pos: number): Block | null {
  const tree = ensureSyntaxTree(state, pos, 200) ?? syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name !== "FencedCode") continue;
      const first = state.doc.lineAt(node.from);
      const last = state.doc.lineAt(node.to);
      const open = FENCE.exec(first.text);
      if (!open) return null;
      const end = FENCE.exec(last.text);
      const closed = last.number > first.number && !!end && closes(end, open[2]);
      return { first, last, closed, prefix: open[1].replace(/[^\s>]/g, " "), fence: open[2] };
    }
  }
  return null;
}

function closes(line: RegExpExecArray, fence: string) {
  return line[2][0] === fence[0] && line[2].length >= fence.length && !line[3].trim();
}

/**
 * Whether a block that was just started has no end of its own. The parser may have
 * taken the start of the next block in the note as the end of this one.
 */
function needsEnd(doc: Text, from: number, fence: string) {
  let open: string | null = fence;
  let own = true;
  for (let n = from + 1; n <= doc.lines; n++) {
    const line = FENCE.exec(doc.line(n).text);
    if (!line) continue;
    if (open === null) open = line[2];
    else if (closes(line, open)) {
      open = null;
      own = false;
    } else if (own && line[2][0] === fence[0] && line[3].trim()) return true;
  }
  return open !== null;
}

const isBlank = (line: Line) => !/[^\s>]/.test(line.text);

/** Goes to the line below the block, and makes one when there is none to write on. */
function leave(state: EditorState, block: Block, cut?: { from: number; to: number }): TransactionSpec {
  const { doc } = state;
  const next = block.closed && block.last.number < doc.lines ? doc.line(block.last.number + 1) : null;
  const removed = cut ? cut.to - cut.from : 0;
  const changes: { from: number; to?: number; insert?: string }[] = cut ? [cut] : [];
  if (next && isBlank(next)) {
    return { changes, selection: { anchor: next.to - removed }, scrollIntoView: true, userEvent: "input" };
  }
  const outer = block.prefix.includes(">") ? "" : block.prefix;
  const insert = (block.closed ? "" : `\n${block.prefix}${block.fence}`) + `\n${outer}`;
  changes.push({ from: block.last.to, insert });
  return { changes, selection: { anchor: block.last.to - removed + insert.length }, scrollIntoView: true, userEvent: "input" };
}

function caretBlock(state: EditorState) {
  const { main, ranges } = state.selection;
  if (state.readOnly || ranges.length > 1 || !main.empty) return null;
  const block = blockAt(state, main.head);
  return block && { block, line: state.doc.lineAt(main.head), head: main.head };
}

/** Enter after ``` adds the end of the block. Enter on a second empty line at the end leaves it. */
export function enterInCode(view: EditorView): boolean {
  const { state } = view;
  const at = caretBlock(state);
  if (!at) return false;
  const { block, line, head } = at;

  if (line.number === block.first.number) {
    if (head !== line.to || !needsEnd(state.doc, line.number, block.fence)) return false;
    const start = `\n${block.prefix}`;
    view.dispatch({
      changes: { from: head, insert: `${start}${start}${block.fence}` },
      selection: { anchor: head + start.length },
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  }

  const lastOfCode = block.closed ? block.last.number - 1 : state.doc.lines;
  if (line.number !== lastOfCode || line.number - 1 <= block.first.number || !isBlank(line)) return false;
  const before = state.doc.line(line.number - 1);
  if (!isBlank(before)) return false;
  const cut = { from: before.from - 1, to: line.to };
  if (block.closed) view.dispatch(leave(state, block, cut));
  else {
    const insert = `\n${block.prefix}${block.fence}\n`;
    view.dispatch({ changes: { ...cut, insert }, selection: { anchor: cut.from + insert.length }, scrollIntoView: true, userEvent: "input" });
  }
  return true;
}

/** Ctrl+Enter leaves the block from anywhere in it. A block without an end gets it at the cursor. */
export function leaveCode(view: EditorView): boolean {
  const at = caretBlock(view.state);
  if (!at) return false;
  view.dispatch(leave(view.state, at.block.closed ? at.block : { ...at.block, last: at.line }));
  return true;
}

/** Arrow down on the last line of the note, when that is code. */
export function downFromCode(view: EditorView): boolean {
  const at = caretBlock(view.state);
  if (!at || at.line.number !== view.state.doc.lines || at.line.number === at.block.first.number) return false;
  if (view.moveToLineBoundary(view.state.selection.main, true).head !== at.line.to) return false;
  view.dispatch(leave(view.state, at.block));
  return true;
}

/** A click or tap in the empty space under a note that ends with a code block. */
function clickBelow(event: MouseEvent, view: EditorView): boolean {
  const { state } = view;
  if (event.button !== 0 || event.shiftKey || state.readOnly) return false;
  const block = blockAt(state, state.doc.length);
  if (!block?.closed || block.last.number !== state.doc.lines) return false;
  const end = view.coordsAtPos(state.doc.length);
  if (!end || event.clientY < end.bottom + 8) return false;
  event.preventDefault();
  view.dispatch(leave(state, block));
  view.focus();
  return true;
}

export const codeFence = [
  Prec.highest(
    keymap.of([
      { key: "Enter", run: enterInCode },
      { key: "Mod-Enter", run: leaveCode },
      { key: "ArrowDown", run: downFromCode },
    ]),
  ),
  EditorView.domEventHandlers({ mousedown: clickBelow }),
];
