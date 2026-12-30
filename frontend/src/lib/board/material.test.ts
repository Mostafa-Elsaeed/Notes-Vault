import { describe, expect, it } from "vitest";
import { parseBoard, writeBoard } from "./file";
import { type BoardThing, changeBoardLinks, linkTo, namesIn, plainText, targetOf } from "./links";
import { CUT, materialOf, shareRoom } from "./material";

const thing = (id: string, type: string, more: Partial<BoardThing> = {}): BoardThing => ({ id, type, version: 1, versionNonce: 5, x: 0, y: 0, ...more });
const card = (id: string, text: string, more: Partial<BoardThing> = {}) => [thing(id, "rectangle", more), thing(`${id}-text`, "text", { originalText: text, text, containerId: id })];
const arrow = (from: string, to: string) => thing(`${from}-${to}`, "arrow", { startBinding: { elementId: from }, endBinding: { elementId: to } });
const files: Record<string, string> = { Budget: "Plans/Budget.md", Secret: "Locked/Secret.md", "Paper.pdf": "Paper.pdf" };
const read = (all: BoardThing[], ...selected: string[]) => materialOf(all, new Set(selected), (name) => files[name] ?? null, (path) => path.startsWith("Locked/"));

describe("what an AI sees of a board", () => {
  it("is the typed text from top to bottom, and in a row from left to right", () => {
    const all = [...card("c", "Third", { y: 300 }), ...card("b", "Second", { x: 400, y: 8 }), ...card("a", "First", { y: 0 })];
    expect(read(all)).toMatchObject({ text: "First\n\nSecond\n\nThird", needsPicture: false });
  });

  it("is only what is selected, with the text in it, when something is", () => {
    const all = [...card("a", "One"), ...card("b", "Two"), thing("ink", "freedraw")];
    const found = read(all, "a");
    expect(found.text).toBe("One");
    expect(found.elements.map((e) => e.id)).toEqual(["a", "a-text"]);
    expect(found.needsPicture).toBe(false);
  });

  it("says arrows between cards as text, and needs a picture for others and for handwriting", () => {
    const two = [...card("a", "Cause"), ...card("b", "Effect")];
    expect(read([...two, arrow("a", "b")])).toMatchObject({ text: "Cause\n\nEffect\n\nCause -> Effect", needsPicture: false });
    expect(read([...two, thing("loose", "arrow")]).needsPicture).toBe(true);
    expect(read([...two, thing("ink", "freedraw")]).needsPicture).toBe(true);
    expect(read([thing("gone", "freedraw", { isDeleted: true })])).toMatchObject({ elements: [], needsPicture: false });
  });

  it("has the files of cards and of links in a text, each once", () => {
    const all = [...card("a", "Budget", { link: "[[Budget]]" }), thing("t", "text", { text: "see [[Budget|money]] and [[Paper.pdf#page=2]], [[Nothing]]" })];
    expect(read(all).files).toEqual(["Plans/Budget.md", "Paper.pdf"]);
  });

  it("leaves out locked files together with the cards that name them", () => {
    const all = [...card("a", "My secret", { link: "[[Secret]]" }), ...card("b", "about [[Secret]]"), ...card("c", "Open")];
    const found = read(all);
    expect(found).toMatchObject({ text: "Open", files: [], locked: ["Locked/Secret.md"] });
    expect(found.elements.map((e) => e.id)).toEqual(["c", "c-text"]);
  });
});

it("long texts share the room that short ones leave", () => {
  expect(shareRoom(["ab", "x".repeat(50), "y".repeat(50)], 22)).toEqual(["ab", `${"x".repeat(10)}\n${CUT}`, `${"y".repeat(10)}\n${CUT}`]);
  expect(shareRoom(["ab", "cd"], 4)).toEqual(["ab", "cd"]);
  expect(shareRoom([], 4)).toEqual([]);
});

it("Markdown on a card is plain text that keeps its links", () => {
  expect(plainText("# Title\n\n- **One** and [[Two]]\n  * 2 * 3 ** 4\n")).toBe("Title\n\n• One and [[Two]]\n  • 2 * 3 ** 4");
});

describe("links on a board", () => {
  it("are those to files, not to the web", () => {
    expect([targetOf(linkTo("A/B")), targetOf("https://example.com"), targetOf(null)]).toEqual(["A/B", null, null]);
    expect(namesIn(thing("a", "text", { link: "[[A]]", text: "[[B#Part|b]]" }))).toEqual(["A", "B"]);
  });

  it("follow a file with a new name, as a newer version of the card", () => {
    const text = writeBoard({ elements: [...card("a", "Old", { link: "[[Old]]" }), ...card("b", "see [[Old|it]]"), ...card("c", "My own words", { link: "[[Old]]" }), thing("w", "rectangle", { link: "https://example.com/Old" })], appState: {}, files: {}, paper: "dots" });
    const next = parseBoard(changeBoardLinks(text, (name) => (name === "Old" ? "New (1)" : null))!);
    const [a, aText, , bText, , own, w] = next.elements as BoardThing[];
    expect([a.link, a.version]).toEqual(["[[New (1)]]", 2]);
    expect(aText).toMatchObject({ text: "New (1)", originalText: "New (1)", version: 2 });
    expect(bText).toMatchObject({ text: "see [[New (1)|it]]", originalText: "see [[New (1)|it]]" });
    expect(own).toMatchObject({ text: "My own words", version: 1 });
    expect(w).toMatchObject({ link: "https://example.com/Old", version: 1 });
    expect(next.paper).toBe("dots");
    expect(changeBoardLinks(text, () => null)).toBeNull();
  });
});
