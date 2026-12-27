import { history, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeFence } from "./codeFence";
import { codeDetection, codeToText, formatAsCode } from "./codeFormat";

let view: EditorView;
afterEach(() => view.destroy());

const PY = "def a(x):\n    return x\n\nprint(a(1))";

/** `|` is the cursor; `«` and `»` are the ends of a selection. */
function open(text: string, on = true) {
  const anchor = text.search(/[|«]/);
  const clean = text.replace(/[|«]/, "");
  const head = clean.indexOf("»");
  const notice = vi.fn();
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: clean.replace("»", ""),
      selection: { anchor, head: head < 0 ? anchor : head },
      extensions: [history(), markdown({ base: markdownLanguage }), codeDetection({ on: () => on, notice }), codeFence],
    }),
  });
  return notice;
}

function paste(text: string, mode?: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  const data: Record<string, string> = { "text/plain": text, "vscode-editor-data": mode ? JSON.stringify({ mode }) : "" };
  Object.assign(event, { clipboardData: { files: [], getData: (type: string) => data[type] ?? "" } });
  view.contentDOM.dispatchEvent(event);
}

const doc = () => view.state.doc.toString();

describe("pasting", () => {
  it("makes a code block, and undoing once gives the plain text", () => {
    const notice = open("Look:\n|");
    paste(PY);
    expect(doc()).toBe(`Look:\n\`\`\`python\n${PY}\n\`\`\`\n`);
    expect(view.state.selection.main.head).toBe(doc().length);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining("Python"));
    undo(view);
    expect(doc()).toBe(`Look:\n${PY}`);
    undo(view);
    expect(doc()).toBe("Look:\n");
  });

  it("is plain once after Ctrl+Shift+V", () => {
    open("|");
    view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "V", ctrlKey: true, shiftKey: true, bubbles: true }));
    paste(PY);
    expect(doc()).not.toContain("```");
    view.dispatch({ changes: { from: 0, to: doc().length } });
    paste(PY);
    expect(doc()).toContain("```python");
  });

  it("goes on its own lines in the middle of a sentence", () => {
    open("one | two");
    paste(PY);
    expect(doc()).toBe(`one \n\`\`\`python\n${PY}\n\`\`\`\n two`);
  });

  it("believes the code editor it comes from", () => {
    open("|");
    paste("a = 1\nb = 2", "python");
    expect(doc()).toBe("```python\na = 1\nb = 2\n```\n");
  });

  it("names the language of the block it goes into", () => {
    open("```\n|\n```");
    paste("SELECT *\nFROM users\nWHERE id = 1");
    expect(doc()).toBe("```sql\nSELECT *\nFROM users\nWHERE id = 1\n```");
  });

  it.each([
    ["normal text", "|", "Hello there,\nhow are you?", undefined, true],
    ["a markdown file from a code editor", "|", PY, "markdown", true],
    ["code in a list", "- |", PY, undefined, true],
    ["properties", "---\na: |\n---\n", PY, undefined, true],
    ["one line in a sentence", "see | here", "SELECT * FROM users WHERE id = 1;", undefined, true],
    ["anything when it is off", "|", PY, "python", false],
  ])("leaves %s alone", (_, before, text, mode, on) => {
    open(before, on);
    paste(text, mode);
    expect(doc()).not.toContain("```");
  });

  it("keeps the language that is written", () => {
    open("```js\n|\n```");
    paste(PY);
    expect(doc().startsWith("```js\n")).toBe(true);
  });
});

describe("leaving a block", () => {
  const go = (to: number) => view.dispatch({ selection: { anchor: to } });
  const type = (text: string) => {
    const at = view.state.selection.main.head;
    view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.type" });
  };

  it("writes the language that was typed", async () => {
    open("```\n|\n```\nend");
    view.focus();
    type("print(1)\nfor i in range(3):\n    print(i)");
    go(view.state.doc.length);
    await Promise.resolve();
    expect(doc().startsWith("```python\n")).toBe(true);
  });

  it("does not change a block that was only looked at", async () => {
    open("```\nprint(1)|\n```\nend");
    view.focus();
    go(view.state.doc.length);
    await Promise.resolve();
    expect(doc().startsWith("```\n")).toBe(true);
  });
});

describe("the commands", () => {
  it("formats the paragraph at the cursor", () => {
    open("Text\n\nselect * from a\nwhere b = 1|\n\nMore");
    expect(formatAsCode(view)).toContain("SQL");
    expect(doc()).toBe("Text\n\n```sql\nselect * from a\nwhere b = 1\n```\n\nMore");
  });

  it("formats the selected lines, without the space before them", () => {
    open("«    if x == 1:\n\n        print(x)\n»End");
    formatAsCode(view);
    expect(doc()).toBe("```python\nif x == 1:\n\n    print(x)\n```\nEnd");
  });

  it("finds the language of a block", () => {
    open("```\nConsole.WriteLine(1);|\n```");
    expect(formatAsCode(view)).toContain("C#");
    expect(doc()).toBe("```csharp\nConsole.WriteLine(1);\n```");
    expect(formatAsCode(view)).toContain("already");
  });

  it("makes a block of text it does not know", () => {
    open("abc|");
    expect(formatAsCode(view)).toContain("not recognised");
    expect(doc()).toBe("```\nabc\n```\n");
  });

  it("takes a block away", () => {
    open("a\n```js\nx|\ny\n```\nb");
    codeToText(view);
    expect(doc()).toBe("a\nx\ny\nb");
  });
});
