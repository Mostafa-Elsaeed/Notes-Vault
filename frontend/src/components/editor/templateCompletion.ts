import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { FRONTMATTER } from "@/lib/ai";
import { matchTemplates, type Template } from "@/lib/templates";

/** Puts the text of a template in place of what is between two points. Properties only work at the top of a note, so only an empty one gets them. */
export function putTemplate(view: EditorView, text: string, from: number, to: number) {
  const { doc } = view.state;
  const isEmpty = !(doc.sliceString(0, from) + doc.sliceString(to)).trim();
  const insert = view.state.toText(isEmpty ? text : text.replace(FRONTMATTER, "").replace(/^\s*\n/, ""));
  const at = isEmpty ? { from: 0, to: doc.length } : { from, to };
  view.dispatch({ changes: { ...at, insert }, selection: { anchor: at.from + insert.length }, userEvent: "input.paste", scrollIntoView: true });
  view.focus();
}

interface Source {
  templates: () => Template[];
  read: (path: string) => Promise<string>;
  notice: (message: string) => void;
}

/** A list of the templates after "#", as in #Meeting or #{Meeting}. What is not chosen from it stays a tag. */
export const templateCompletion = ({ templates, read, notice }: Source) => (context: CompletionContext): CompletionResult | null => {
  const match = context.matchBefore(/(?:^|[\s(])#\{?(?:[^\s#{}][^#{}\n]*)?$/);
  if (!match) return null;
  const start = match.from + match.text.indexOf("#");
  const typed = context.state.sliceDoc(start + 1, context.pos).replace(/^\{/, "");
  const found = matchTemplates(templates(), typed);
  if (!found.length) return null;
  // In code and in properties, "#" starts a comment.
  for (let node: ReturnType<typeof at> | null = at(context); node; node = node.parent) if (/Code/.test(node.name)) return null;
  if (start < (FRONTMATTER.exec(context.state.doc.toString())?.[0].length ?? 0)) return null;

  const apply = (path: string) => (view: EditorView, _: Completion, __: number, to: number) => {
    // The bracket that the editor closed by itself.
    const end = view.state.sliceDoc(start + 1, start + 2) === "{" && view.state.sliceDoc(to, to + 1) === "}" ? to + 1 : to;
    const before = view.state.sliceDoc(start, end);
    read(path).then(
      (text) => {
        // Reading takes a moment, in which more can be typed.
        const still = view.state.sliceDoc(start, end) === before;
        const { from, to: until } = view.state.selection.main;
        putTemplate(view, text, still ? start : from, still ? end : until);
      },
      (error) => notice((error as Error).message),
    );
  };
  return {
    from: context.pos - typed.length,
    filter: false,
    options: found.map((t) => ({ label: t.name, detail: "Template", apply: apply(t.path) })),
  };
};

const at = (context: CompletionContext) => syntaxTree(context.state).resolveInner(context.pos, -1);
