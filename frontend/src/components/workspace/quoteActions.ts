// Passages of pages and PDFs, taken over into the note next to them.

import { placeBlock, quoteBlock } from "@/lib/cite/quote";
import { editorViews } from "@/lib/plugins/editors";
import { others } from "@/lib/tiles";
import { editNote } from "@/lib/vault/edit";
import { basename, isMarkdown, join, parentOf, stem } from "@/lib/vault/paths";
import type { ActionCore } from "./actionCore";
import type { Workspace } from "./WorkspaceContext";

type Options = ActionCore & Pick<Workspace, "askConfirm" | "openBeside">;

export function quoteActions({ vault, saves, report, layout, layoutNow, askConfirm, openBeside }: Options): Pick<Workspace, "noteBeside" | "takeNotes" | "quote"> {
  const noteLeaf = (from: string, l = layoutNow()) =>
    others(l, from).find(({ path }) => path && isMarkdown(path) && vault.exists(path) && !vault.isClosed(path));
  const noteBeside = (from: string, l = layoutNow()) => noteLeaf(from, l)?.path ?? null;

  /** The note about a page or PDF, next to it. */
  const notesOn = async (path: string) => {
    const note = join(parentOf(path), `Notes on ${stem(path)}.md`);
    if (!vault.exists(note)) await vault.create(note, "");
    return note;
  };

  const quote: Workspace["quote"] = async (from, passage) => {
    try {
      const beside = noteBeside(from);
      const note = beside ?? (await notesOn(passage.path));
      const lock = vault.lockOf(passage.path);
      if (lock !== null && vault.lockOf(note) !== lock) {
        const text = `"${basename(passage.path)}" is in a locked folder, and "${stem(note)}" is not. The quote can be read there without the passphrase.`;
        if (!(await askConfirm("Copy out of the locked folder?", text, "Copy the quote"))) return false;
      }
      const block = quoteBlock(passage, vault.linkText(passage.path, note), stem(passage.path));
      const leaf = beside ? noteLeaf(from) : undefined;
      const view = leaf?.mode === "source" ? editorViews.get(leaf.id) : undefined;
      if (view) {
        const { at, insert } = placeBlock(view.state.doc.toString(), view.state.selection.main.head, block);
        view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
        // The highlight in the page comes from the saved note.
        await saves.flush(note);
      } else {
        await editNote(vault, saves, note, (text) => {
          const { at, insert } = placeBlock(text, 0, block);
          return text.slice(0, at) + insert + text.slice(at);
        });
        if (!beside) openBeside(note, from);
      }
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  };

  return {
    quote,
    // For drawing, when layoutNow still gives the layout from before.
    noteBeside: (from) => noteBeside(from, layout),
    takeNotes: async (from) => {
      const path = layoutNow().leaves.find((x) => x.id === from)?.path;
      if (!path) return;
      try {
        openBeside(await notesOn(path), from);
      } catch (error) {
        report(error);
      }
    },
  };
}
