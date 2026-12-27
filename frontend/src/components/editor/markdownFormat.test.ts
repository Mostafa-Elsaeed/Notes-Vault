// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { insertLink, setHeading, toggleList, toggleMark, toggleQuote, toggleTask } from "./markdownFormat";

/** "|" is the cursor, or two of them the selection. */
function after(text: string, ...steps: ((view: EditorView) => void)[]) {
  const [a, b, c] = text.split("|");
  const doc = a + b + (c ?? "");
  const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: a.length, head: c === undefined ? a.length : a.length + b.length } }) });
  for (const step of steps) step(view);
  const { from, to } = view.state.selection.main;
  const out = view.state.doc.toString();
  view.destroy();
  return from === to ? `${out.slice(0, from)}|${out.slice(from)}` : `${out.slice(0, from)}|${out.slice(from, to)}|${out.slice(to)}`;
}
const bold = (v: EditorView) => toggleMark(v, "**");
const italic = (v: EditorView) => toggleMark(v, "*");

describe("marks", () => {
  it("go around the selection or the word, and away again", () => {
    expect(after("a |word| b", bold)).toBe("a **|word|** b");
    expect(after("a |word| b", bold, bold)).toBe("a |word| b");
    expect(after("a wo|rd b", bold)).toBe("a **wo|rd** b");
    expect(after("a wo|rd b", bold, bold)).toBe("a wo|rd b");
    expect(after("a | b", bold)).toBe("a **|** b");
    expect(after("a |**word**| b", bold)).toBe("a |word| b");
    expect(after("|word|", (v) => toggleMark(v, "=="))).toBe("==|word|==");
  });

  it("know bold from italic", () => {
    expect(after("|word|", bold, italic)).toBe("***|word|***");
    expect(after("|word|", bold, italic, italic)).toBe("**|word|**");
    expect(after("|word|", bold, italic, bold)).toBe("*|word|*");
    expect(after("|word|", italic, italic)).toBe("|word|");
  });

  it("make links", () => {
    expect(after("see |here| now", insertLink)).toBe("see [here](|) now");
    expect(after("see |https://a.example/b| now", insertLink)).toBe("see [|](https://a.example/b) now");
    expect(after("see | now", insertLink)).toBe("see [|]() now");
  });
});

describe("the start of lines", () => {
  it("becomes a heading of a level, or none", () => {
    expect(after("Ti|tle", (v) => setHeading(v, 2))).toBe("## Ti|tle");
    expect(after("# Ti|tle", (v) => setHeading(v, 3))).toBe("### Ti|tle");
    expect(after("## Ti|tle", (v) => setHeading(v, 2))).toBe("Ti|tle");
    expect(after("## Ti|tle", (v) => setHeading(v, 0))).toBe("Ti|tle");
  });

  it("becomes a list, a task or a quote", () => {
    const all = "|one\n\n  two\n3. three|";
    expect(after(all, (v) => toggleList(v, "bullet")).replaceAll("|", "")).toBe("- one\n\n  - two\n- three");
    expect(after(all, (v) => toggleList(v, "number")).replaceAll("|", "")).toBe("1. one\n\n  2. two\n3. three");
    expect(after("- o|ne", (v) => toggleList(v, "bullet"))).toBe("o|ne");
    expect(after("o|ne", toggleTask)).toBe("- [ ] o|ne");
    expect(after("o|ne", toggleTask, toggleTask)).toBe("- [x] o|ne");
    expect(after("o|ne", toggleTask, toggleTask, toggleTask)).toBe("- [ ] o|ne");
    expect(after("- o|ne", toggleTask)).toBe("- [ ] o|ne");
    expect(after("|", toggleTask)).toBe("- [ ] |");
    expect(after("o|ne", toggleQuote)).toBe("> o|ne");
    expect(after("o|ne", toggleQuote, toggleQuote)).toBe("o|ne");
  });
});
