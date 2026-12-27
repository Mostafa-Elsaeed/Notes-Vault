import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/** The classes for the colours, the same while writing and reading. */
export const highlightStyle = HighlightStyle.define([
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
