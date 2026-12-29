// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { insertTable, tableEditing } from "./tables";

// The browser of the tests has no layout.
Element.prototype.scrollIntoView = () => {};
Object.defineProperty(HTMLElement.prototype, "innerText", { get() { return (this as HTMLElement).textContent; } });

const table = "| a | b |\n| - | - |\n| 1 | 2 |";
function editor(doc: string, at: number) {
  const extensions = tableEditing({ render: (text) => text, openLink: () => {}, showMenu: () => {} });
  const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: at }, extensions }), parent: document.body });
  view.dispatch({});
  return view;
}
const type = (view: EditorView, text: string) => view.dispatch({ ...view.state.replaceSelection(text), userEvent: "input.type" });

describe("writing around a table", () => {
  it("keeps what is typed directly below it out of it", () => {
    const view = editor(`${table}\n`, table.length + 1);
    for (const letter of "end") type(view, letter);
    expect(view.state.doc.toString()).toBe(`${table}\n\nend`);
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
  });
  it("does not add lines elsewhere", () => {
    const view = editor(`${table}\n\n`, table.length + 2);
    type(view, "end");
    expect(view.state.doc.toString()).toBe(`${table}\n\nend`);
  });
  it("puts empty lines around a new one", () => {
    const view = editor("one\n\nthree", 4);
    insertTable(view);
    expect(view.state.doc.toString()).toMatch(/^one\n\n\|[^]*\|\n\nthree$/);
    expect(view.dom.querySelectorAll("th")).toHaveLength(3);
  });
  it("shows the text while the cursor is in it", () => {
    const view = editor(table, 3);
    expect(view.dom.querySelector(".cm-table")).toBeNull();
    view.dispatch({ selection: { anchor: 0 } });
    expect(view.dom.querySelector(".cm-table")).not.toBeNull();
  });
});
