import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { enterInCode, leaveCode } from "./codeFence";

/** `|` is the cursor. Gives the text after the command, or null when it did nothing. */
function run(command: (view: EditorView) => boolean, text: string) {
  const at = text.indexOf("|");
  const view = new EditorView({
    state: EditorState.create({
      doc: text.replace("|", ""),
      selection: { anchor: at },
      extensions: [markdown({ base: markdownLanguage })],
    }),
  });
  const done = command(view);
  const doc = view.state.doc.toString();
  const head = view.state.selection.main.head;
  view.destroy();
  return done ? `${doc.slice(0, head)}|${doc.slice(head)}` : null;
}

describe("Enter after ```", () => {
  it.each([
    ["at the end of a note", "```|", "```\n|\n```"],
    ["with a language", "a\n\n```js|", "a\n\n```js\n|\n```"],
    ["with text below", "```|\ntext", "```\n|\n```\ntext"],
    ["above another block", "```|\n\n```\nx\n```", "```\n|\n```\n\n```\nx\n```"],
    ["above a block with a language", "```|\n\n```js\nx\n```", "```\n|\n```\n\n```js\nx\n```"],
    ["with tildes", "~~~|", "~~~\n|\n~~~"],
    ["in a list", "- ```|", "- ```\n  |\n  ```"],
    ["in a quote", "> ```|", "> ```\n> |\n> ```"],
  ])("adds the end %s", (_, before, after) => expect(run(enterInCode, before)).toBe(after));

  it.each([
    ["a block that has an end", "```|\nx\n```"],
    ["the end of a block", "```\nx\n```|"],
    ["a line of code", "```\nx|\n```"],
    ["normal text", "x|"],
  ])("leaves %s alone", (_, before) => expect(run(enterInCode, before)).toBeNull());
});

describe("leaving a block", () => {
  it.each([
    ["the second empty line", "```\nx\n\n|\n```", "```\nx\n```\n|"],
    ["with text below", "```\nx\n\n|\n```\ntext", "```\nx\n```\n|\ntext"],
    ["with an empty line below", "```\nx\n\n|\n```\n\ntext", "```\nx\n```\n|\ntext"],
    ["a block without an end", "```\nx\n\n|", "```\nx\n```\n|"],
  ])("with Enter: %s", (_, before, after) => expect(run(enterInCode, before)).toBe(after));

  it.each([
    ["one empty line", "```\nx\n|\n```"],
    ["empty lines between code", "```\nx\n\n|\ny\n```"],
  ])("Enter stays in the code: %s", (_, before) => expect(run(enterInCode, before)).toBeNull());

  it.each([
    ["from the middle", "```\nx|\ny\n```", "```\nx\ny\n```\n|"],
    ["closing it at the cursor", "```\nx|\ntext", "```\nx\n```\n|\ntext"],
  ])("with Ctrl+Enter: %s", (_, before, after) => expect(run(leaveCode, before)).toBe(after));
});
