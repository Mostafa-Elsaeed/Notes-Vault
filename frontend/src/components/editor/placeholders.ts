import { Decoration, type DecorationSet, type EditorView, MatchDecorator, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { PLACEHOLDER } from "@/lib/templates";

const marks = new MatchDecorator({ regexp: PLACEHOLDER, decoration: Decoration.mark({ class: "cm-placeholder-value" }) });

/** Marks what a template fills in. The styles only show it in templates. */
export const placeholders = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = marks.createDeco(view);
    }
    update(update: ViewUpdate) {
      this.decorations = marks.updateDeco(update, this.decorations);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
