import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installDomHelpers } from "./dom";
import { Editor } from "./editor";
import {
  debounce,
  getAllTags,
  getFrontMatterInfo,
  Menu,
  normalizePath,
  Notice,
  parseFrontMatterTags,
  prepareFuzzySearch,
  requireApiVersion,
  Setting,
} from "./obsidian";

installDomHelpers();

describe("DOM helpers", () => {
  it("adds Obsidian's element helpers", () => {
    const root = document.createElement("div");
    const child = root.createDiv({ cls: "a b", text: "hi", attr: { "data-x": 1 } });
    expect(child.outerHTML).toBe('<div class="a b" data-x="1">hi</div>');
    child.createSpan({ text: "!" });
    expect(child.textContent).toBe("hi!");
    child.toggleClass("on", true);
    expect(child.hasClass("on")).toBe(true);
    child.setText("bye");
    expect(child.innerHTML).toBe("bye");
    root.empty();
    expect(root.childNodes).toHaveLength(0);
    expect(createEl("button", { text: "Go" }).textContent).toBe("Go");
    expect(([1, 2, 3] as unknown as { last(): number }).last()).toBe(3);
    expect(Object.keys(Element.prototype)).not.toContain("addClass");
  });
});

describe("Editor", () => {
  const make = (doc: string) => new Editor(new EditorView({ doc, parent: document.body }));

  it("maps line/ch positions", () => {
    const editor = make("one\ntwo\nthree");
    expect(editor.lineCount()).toBe(3);
    expect(editor.getLine(1)).toBe("two");
    expect(editor.posToOffset({ line: 2, ch: 2 })).toBe(10);
    expect(editor.offsetToPos(5)).toEqual({ line: 1, ch: 1 });
    editor.replaceRange("TWO", { line: 1, ch: 0 }, { line: 1, ch: 3 });
    expect(editor.getValue()).toBe("one\nTWO\nthree");
  });

  it("handles selections and transactions", () => {
    const editor = make("hello world");
    editor.setSelection({ line: 0, ch: 6 }, { line: 0, ch: 11 });
    expect(editor.getSelection()).toBe("world");
    expect(editor.somethingSelected()).toBe(true);
    editor.replaceSelection("there");
    expect(editor.getValue()).toBe("hello there");
    expect(editor.getCursor()).toEqual({ line: 0, ch: 11 });
    editor.transaction({
      changes: [{ from: { line: 0, ch: 0 }, to: { line: 0, ch: 5 }, text: "hi" }],
      selection: { from: { line: 0, ch: 0 }, to: { line: 0, ch: 2 } },
    });
    expect(editor.getValue()).toBe("hi there");
    expect(editor.getSelection()).toBe("hi");
  });
});

describe("obsidian helpers", () => {
  afterEach(() => vi.useRealTimers());

  it("normalizes paths", () => {
    expect(normalizePath("//a\\b//c/")).toBe("a/b/c");
    expect(normalizePath("")).toBe("/");
  });

  it("reads frontmatter and tags", () => {
    const info = getFrontMatterInfo("---\ntags: [x, y]\n---\nbody");
    expect(info.exists).toBe(true);
    expect(info.frontmatter).toBe("tags: [x, y]");
    expect(parseFrontMatterTags({ tags: ["x", "#y"] })).toEqual(["#x", "#y"]);
    expect(getAllTags({ frontmatter: { tags: "a" }, tags: [{ tag: "#b", position: {} as never }] })).toEqual(["#a", "#b"]);
  });

  it("debounces", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100, true);
    d(1);
    d(2);
    vi.advanceTimersByTime(99);
    d(3);
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(3);
  });

  it("fuzzy searches", () => {
    const search = prepareFuzzySearch("dly nt");
    expect(search("Daily note")).not.toBeNull();
    expect(search("Weekly")).toBeNull();
  });

  it("compares API versions", () => {
    expect(requireApiVersion("0.15.0")).toBe(true);
    expect(requireApiVersion("99.0.0")).toBe(false);
  });

  it("builds settings, notices and menus", () => {
    const el = document.createElement("div");
    let value = "";
    new Setting(el)
      .setName("Mode")
      .addDropdown((d) => d.addOptions({ a: "A", b: "B" }).setValue("b").onChange((v) => (value = v)));
    const select = el.querySelector("select")!;
    expect(select.value).toBe("b");
    select.value = "a";
    select.dispatchEvent(new Event("change"));
    expect(value).toBe("a");

    const notice = new Notice("Saved", 0);
    expect(document.body.textContent).toContain("Saved");
    notice.hide();
    expect(document.body.textContent).not.toContain("Saved");

    let clicked = false;
    const menu = new Menu().addItem((i) => i.setTitle("Do it").onClick(() => (clicked = true)));
    menu.showAtPosition({ x: 10, y: 10 });
    document.querySelector<HTMLElement>(".menu .menu-item")!.click();
    expect(clicked).toBe(true);
    expect(document.querySelector(".menu")).toBeNull();
  });
});
