import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { FRONTMATTER } from "@/lib/ai";
import { endWithComma, fieldsIn } from "@/lib/tasks/fields";
import { FieldWidget } from "./taskFields";
import { tickRepeating } from "./tick";

/**
 * "Live preview": markdown syntax is hidden and rendered in place, except around the cursor,
 * where the raw text comes back so it can be edited.
 */

export interface LivePreviewOptions {
  openLink: (linktext: string, newLeaf: boolean) => void;
  isResolved: (linktext: string) => boolean;
}

const hidden = Decoration.replace({});

class BulletWidget extends WidgetType {
  toDOM() {
    const span = document.createElement("span");
    span.className = "list-bullet";
    span.textContent = "•";
    return span;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
    readonly begun = false,
  ) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos && other.begun === this.begun;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = `task-list-item-checkbox${this.begun ? " is-doing" : ""}`;
    box.checked = this.checked;
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (!this.checked && tickRepeating(view, this.pos)) return;
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? " " : "x" } });
    });
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class TextWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: TextWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement("span");
    span.textContent = this.text;
    return span;
  }
}

class RuleWidget extends WidgetType {
  toDOM() {
    const hr = document.createElement("hr");
    hr.className = "cm-hr";
    return hr;
  }
}

const WIKILINK = /(!?)\[\[([^\]\n]+?)\]\]/g;
const TAG = /(^|[\s(])(#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
const HIGHLIGHT = /==(?!\s)([^=\n]+?)==/g;

function build(view: EditorView, options: LivePreviewOptions): DecorationSet {
  const { state } = view;
  const decorations: Range<Decoration>[] = [];
  const ranges = state.selection.ranges;
  const focused = view.hasFocus;
  const touches = (from: number, to: number) => focused && ranges.some((r) => r.from <= to && r.to >= from);
  const touchesLine = (pos: number) => {
    const line = state.doc.lineAt(pos);
    return touches(line.from, line.to);
  };
  const add = (from: number, to: number, deco: Decoration) => {
    if (from < to || deco.spec.widget || deco.spec.class) decorations.push(deco.range(from, to));
  };
  const childMarks = (node: SyntaxNodeRef, names: string[]) => {
    const marks: { from: number; to: number }[] = [];
    const cursor = node.node.cursor();
    if (cursor.firstChild()) {
      do {
        if (names.includes(cursor.name)) marks.push({ from: cursor.from, to: cursor.to });
      } while (cursor.nextSibling());
    }
    return marks;
  };

  // The properties at the top. To the Markdown parser they are a line and a heading.
  const properties = FRONTMATTER.exec(state.sliceDoc(0, 20_000))?.[0].trimEnd().length ?? 0;
  for (let pos = 0; pos < properties; ) {
    const line = state.doc.lineAt(pos);
    decorations.push(Decoration.line({ class: "cm-properties-line" }).range(line.from));
    pos = line.to + 1;
  }

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        if (node.from < properties && name !== "Document") return false;
        const heading = /^ATXHeading(\d)$/.exec(name);
        if (heading) {
          const line = state.doc.lineAt(node.from);
          decorations.push(Decoration.line({ class: `HyperMD-header HyperMD-header-${heading[1]}` }).range(line.from));
          if (!touchesLine(node.from)) {
            for (const mark of childMarks(node, ["HeaderMark"])) {
              const end = state.sliceDoc(mark.to, mark.to + 1) === " " ? mark.to + 1 : mark.to;
              add(mark.from, end, hidden);
            }
          }
          return;
        }

        switch (name) {
          case "Emphasis":
          case "StrongEmphasis":
          case "Strikethrough":
          case "InlineCode":
            if (!touches(node.from, node.to)) {
              for (const mark of childMarks(node, ["EmphasisMark", "StrikethroughMark", "CodeMark"])) {
                add(mark.from, mark.to, hidden);
              }
            }
            break;

          case "Link": {
            if (touches(node.from, node.to)) break;
            const marks = childMarks(node, ["LinkMark"]);
            const url = childMarks(node, ["URL"])[0];
            if (marks.length < 2 || !url) break;
            const href = state.sliceDoc(url.from, url.to);
            const external = /^[a-z][a-z0-9+.-]*:/i.test(href);
            add(node.from, marks[0].to, hidden);
            decorations.push(
              Decoration.mark({
                class: external ? "cm-link-rendered external-link" : "cm-link-rendered cm-wikilink",
                attributes: external ? { "data-url": href } : { "data-href": decodeSafe(href) },
              }).range(marks[0].to, marks[1].from),
            );
            add(marks[1].from, node.to, hidden);
            return false;
          }

          case "ListMark": {
            // A task that was begun, "- [/] text", is a part of Quanta and not of Markdown.
            const box = node.to + 1;
            if (/^ \[\/\](?:\s|$)/.test(state.sliceDoc(node.to, node.to + 5)) && !touches(box, box + 3)) {
              add(box, box + 3, Decoration.replace({ widget: new CheckboxWidget(false, box, true) }));
            }
            const parent = node.node.parent?.parent;
            if (parent?.name === "BulletList" && !touchesLine(node.from)) {
              const isTask = state.sliceDoc(node.to, node.to + 4).match(/^ \[[ xX/]\]/);
              add(node.from, node.to, isTask ? hidden : Decoration.replace({ widget: new BulletWidget() }));
            }
            break;
          }

          case "TaskMarker": {
            if (!touches(node.from, node.to)) {
              const checked = state.sliceDoc(node.from + 1, node.from + 2).toLowerCase() === "x";
              add(node.from, node.to, Decoration.replace({ widget: new CheckboxWidget(checked, node.from) }));
              if (checked) {
                const line = state.doc.lineAt(node.from);
                decorations.push(Decoration.line({ class: "cm-task-checked" }).range(line.from));
              }
            }
            break;
          }

          case "HorizontalRule":
            if (!touchesLine(node.from)) add(node.from, node.to, Decoration.replace({ widget: new RuleWidget() }));
            break;

          case "Blockquote": {
            const head = state.doc.lineAt(node.from);
            const callout = /^(>\s*)(\[!([\w-]+)\][+-]?[ \t]*)(.*)$/.exec(state.sliceDoc(node.from, head.to));
            const attributes = callout ? { "data-callout": callout[3].toLowerCase() } : undefined;
            for (let pos = node.from; pos <= node.to; ) {
              const line = state.doc.lineAt(pos);
              const edges = callout ? ` cm-callout${line.from === head.from ? " cm-callout-title" : ""}${line.to >= node.to ? " cm-callout-end" : ""}` : "";
              decorations.push(Decoration.line({ class: `cm-blockquote-line${edges}`, attributes }).range(line.from));
              pos = line.to + 1;
            }
            // The kind is only words when there is no title.
            if (callout && !touchesLine(node.from)) {
              const at = node.from + callout[1].length;
              const name = callout[3][0].toUpperCase() + callout[3].slice(1).toLowerCase();
              add(at, at + callout[2].length, callout[4].trim() ? hidden : Decoration.replace({ widget: new TextWidget(name) }));
            }
            break;
          }

          case "QuoteMark":
            if (!touchesLine(node.from)) {
              const end = state.sliceDoc(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
              add(node.from, end, hidden);
            }
            break;

          case "FencedCode": {
            const first = state.doc.lineAt(node.from).number;
            const last = state.doc.lineAt(node.to).number;
            for (let n = first; n <= last; n++) {
              const line = state.doc.line(n);
              const edge = n === first ? " cm-codeblock-begin" : n === last ? " cm-codeblock-end" : "";
              decorations.push(Decoration.line({ class: `cm-codeblock-line${edge}` }).range(line.from));
            }
            return false;
          }
        }
        return undefined;
      },
    });

    // Obsidian-specific syntax that the CommonMark parser does not know about.
    const text = state.sliceDoc(from, to);
    const inCode = (pos: number) => {
      const n = syntaxTree(state).resolveInner(pos, 1).name;
      return /Code|CodeText|CodeInfo/.test(n);
    };

    for (const m of text.matchAll(WIKILINK)) {
      const start = from + m.index;
      const end = start + m[0].length;
      if (inCode(start)) continue;
      const target = m[2];
      const pipe = target.indexOf("|");
      const linktext = pipe >= 0 ? target.slice(0, pipe) : target;
      const resolved = options.isResolved(linktext);
      const cls = `cm-wikilink${resolved ? "" : " is-unresolved"}${m[1] ? " cm-embed" : ""}`;
      if (touches(start, end)) {
        decorations.push(Decoration.mark({ class: `${cls} cm-wikilink-source` }).range(start, end));
        continue;
      }
      const open = start + m[1].length + 2;
      const visibleFrom = pipe >= 0 ? open + pipe + 1 : open;
      add(start, visibleFrom, hidden);
      decorations.push(
        Decoration.mark({ class: cls, attributes: { "data-href": linktext } }).range(visibleFrom, end - 2),
      );
      add(end - 2, end, hidden);
    }

    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      for (const field of fieldsIn(line.text)) {
        const start = line.from + field.from;
        if (start < properties || inCode(start) || touches(start, line.from + field.to)) continue;
        add(start, line.from + field.to, Decoration.replace({ widget: new FieldWidget(field) }));
        // The labels are apart from each other without it.
        const end = line.from + endWithComma(line.text, field);
        if (!touchesLine(start)) add(line.from + field.to, end, hidden);
      }
      pos = line.to + 1;
    }

    for (const m of text.matchAll(TAG)) {
      const start = from + m.index + m[1].length;
      if (inCode(start)) continue;
      decorations.push(Decoration.mark({ class: "cm-hashtag", attributes: { "data-tag": m[2] } }).range(start, start + m[2].length));
    }

    for (const m of text.matchAll(HIGHLIGHT)) {
      const start = from + m.index;
      const end = start + m[0].length;
      if (inCode(start)) continue;
      if (!touches(start, end)) {
        add(start, start + 2, hidden);
        add(end - 2, end, hidden);
      }
      decorations.push(Decoration.mark({ class: "cm-highlight" }).range(start, end));
    }
  }

  return Decoration.set(decorations, true);
}

function decodeSafe(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function livePreview(options: LivePreviewOptions) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, options);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged) {
          this.decorations = build(update.view, options);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );

  const clicks = EditorView.domEventHandlers({
    mousedown(event) {
      const target = event.target as HTMLElement;
      const link = target.closest<HTMLElement>(".cm-wikilink[data-href]");
      if (link && !link.classList.contains("cm-wikilink-source") && event.button === 0) {
        event.preventDefault();
        options.openLink(link.dataset.href!, event.ctrlKey || event.metaKey);
        return true;
      }
      const external = target.closest<HTMLElement>(".external-link[data-url]");
      if (external && event.button === 0) {
        event.preventDefault();
        window.open(external.dataset.url, "_blank", "noopener,noreferrer");
        return true;
      }
      return false;
    },
  });

  return [plugin, clicks];
}
