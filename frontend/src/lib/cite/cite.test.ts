// @vitest-environment jsdom
import { describe as group, expect, it } from "vitest";
import { renderMarkdown } from "../markdown";
import { otherPane, settle, showBeside, shown } from "../split";
import { parseLinktext, parseMetadata } from "../vault/metadata";
import { describe, mark } from "./passages";
import { citations, formatPlace, parsePlace, shorten } from "./place";
import { placeBlock, quoteBlock } from "./quote";
import { arrange } from "./rtl";
import { decodePage, safePage } from "./safePage";

const root = (html: string) => {
  document.body.innerHTML = html;
  return document.body;
};
const textNode = (text: string) => {
  const walker = document.createTreeWalker(document.body, 4);
  while (walker.nextNode()) if ((walker.currentNode as Text).data.includes(text)) return walker.currentNode as Text;
  throw new Error(text);
};
const select = (from: string, to: string) => {
  const range = document.createRange();
  const a = textNode(from);
  range.setStart(a, a.data.indexOf(from));
  const b = textNode(to);
  range.setEnd(b, b.data.indexOf(to) + to.length);
  return range;
};
const marked = (place = 0) => [...document.querySelectorAll(`mark[data-place="${place}"]`)].map((m) => m.textContent).join("");

group("links to a place", () => {
  it("survive the way into a note and back", () => {
    for (const quote of ['a [b] | #c & d=e % ^ "x" *y* _z_ ==h== `code` <b> $1 http://a.b', "نص عربي للاختبار", "100% \\ sure", "日本語"]) {
      const link = `[[Some/Paper.pdf${formatPlace({ page: 3, quote, end: quote, nth: 2 })}|Paper]]`;
      const meta = parseMetadata(`> — ${link}, p. 3`);
      expect(meta.links).toHaveLength(1);
      expect(meta.tags).toHaveLength(0);
      expect(parsePlace(parseLinktext(meta.links[0].link).subpath)).toEqual({ page: 3, quote, end: quote, nth: 2 });
      const vault = { getFirstLinkpathDest: () => ({ path: "Some/Paper.pdf" }), cachedRead: () => undefined };
      const html = new DOMParser().parseFromString(renderMarkdown(link, "n.md", vault), "text/html");
      expect(html.querySelector("a.internal-link")!.getAttribute("data-href")).toBe(meta.links[0].link);
      expect(html.body.textContent!.trim()).toBe("Paper");
    }
  });
  it("keep letters readable, and are not headings", () => {
    expect(formatPlace({ quote: "الفصل الأول" })).toBe("#quote=الفصل الأول");
    expect(parsePlace("#A heading")).toBeNull();
    expect(parsePlace("#page=0")).toBeNull();
    expect(parsePlace("#page=2")).toEqual({ page: 2 });
  });
  it("are short for long passages", () => {
    const { quote, end } = shorten("word ".repeat(200) + "last one");
    expect(quote!.length).toBeLessThanOrEqual(45);
    expect(end!.endsWith("word last one")).toBe(true);
    expect(shorten("字".repeat(300)).quote).toHaveLength(45);
  });
  it("are found in the notes", () => {
    const meta = parseMetadata("[[P.pdf#page=1&quote=x|P]] [[P.pdf]] [[Q.pdf#page=2]]");
    const vault = {
      getBacklinks: () => [{ source: "N.md", count: 3 }],
      getFileCache: () => meta,
      getFirstLinkpathDest: (l: string) => ({ path: parseLinktext(l).path }) as never,
    };
    expect(citations(vault, "p.pdf")).toEqual([{ note: "N.md", link: "P.pdf#page=1&quote=x", place: { page: 1, quote: "x" } }]);
  });
});

group("passages", () => {
  it("are found again over several elements", () => {
    const body = root("<p>One <b>two</b> three.</p>\n<ul>\n<li>four</li>\n<li>five six</li></ul>");
    const place = describe(body, select("two", "five"))!;
    expect(mark(body, [place])).toEqual([true]);
    expect(marked()).toBe("two three.fourfive");
    // Nothing that would break the list.
    expect(body.querySelector("ul > mark")).toBeNull();
    mark(body, []);
    expect(body.innerHTML).toBe("<p>One <b>two</b> three.</p>\n<ul>\n<li>four</li>\n<li>five six</li></ul>");
  });
  it("are described in readable words", () => {
    const body = root("<p>the <b>night</b>, and</p><p>Words<span> </span><span>\uFB01</span><span>ll</span><br><span>it</span></p>");
    const range = document.createRange();
    range.selectNodeContents(body);
    expect(describe(body, range)).toEqual({ quote: "the night, and Words \uFB01ll it" });
    expect(mark(body, [{ quote: "words fill it" }])).toEqual([true]);
  });
  it("tell apart the same words", () => {
    const body = root("<p>again</p><p>again</p><p id=x>again</p>");
    const range = document.createRange();
    range.selectNodeContents(document.getElementById("x")!);
    const place = describe(body, range)!;
    expect(place).toEqual({ quote: "again", nth: 3 });
    mark(body, [place]);
    expect(document.querySelector("#x mark")).not.toBeNull();
    expect(document.querySelectorAll("mark")).toHaveLength(1);
  });
  it("can overlap and be marked again", () => {
    const body = root("<p>a b c d e f g</p>");
    const places = [{ quote: "b c d" }, { quote: "d e" }, { quote: "gone" }];
    for (let i = 0; i < 3; i++) expect(mark(body, places)).toEqual([true, true, false]);
    expect(body.textContent).toBe("a b c d e f g");
    expect(marked(0)).toBe("b c d");
    expect(marked(1).trim()).toBe("e");
  });
  it("ignore line breaks, hyphens and capitals", () => {
    const body = root("<span>The exam-</span><br><span>ple is</span><br><span>Here now</span>");
    expect(mark(body, [{ page: 1, quote: "example is here" }])).toEqual([true]);
    expect(marked()).toBe("exam-ple isHere");
  });
  it("that go on on the next page are marked to the end of this one", () => {
    const body = root("<span>start of it</span><span>rest</span>");
    expect(mark(body, [{ page: 1, quote: "of it", end: "elsewhere" }])).toEqual([true]);
    expect(marked()).toBe("of itrest");
  });
  it("use the whole text when the last words come twice", () => {
    const tail = "and these are the closing words of this very long sentence";
    const text = `At the beginning of everything there was a remark, ${tail}, and later on again ${tail}`;
    const body = root(`<p>${text}</p>`);
    const range = document.createRange();
    range.selectNodeContents(body.firstElementChild!);
    const place = describe(body, range)!;
    mark(body, [place]);
    expect(marked()).toBe(text);
  });
  it("leave drawings and hidden code alone", () => {
    const body = root("<style>quoted</style><svg><text>quoted</text></svg><p>quoted</p>");
    expect(describe(body, select("quoted", "quoted"))).not.toBeUndefined();
    mark(body, [{ quote: "quoted" }]);
    expect(document.querySelector("p mark")).not.toBeNull();
    expect(document.querySelector("style mark, svg mark")).toBeNull();
  });
});

group("right to left", () => {
  const line = (texts: string[], top = 0) => texts.map((text, i) => ({ text, left: i * 10, right: i * 10 + 10, top, bottom: top + 12 }));
  it("is read from the right, with numbers and Latin words from the left", () => {
    // As it is drawn: ". 25 ab ﻢﻗر"
    expect(arrange(line([".", "2", "5", " ", "ab", " ", "\uFEE2", "\uFED7", "\u0631"]))).toBe("\u0631\u0642\u0645 25 ab.");
  });
  it("leaves other lines alone, and keeps the lines", () => {
    expect(arrange([...line(["One ", "two"]), ...line(["\u0628", "\u0627"], 20)])).toBe("One two\n\u0627\u0628");
  });
});

group("quotes in a note", () => {
  it("look like the source", () => {
    const block = quoteBlock(
      { path: "P.html", text: "# Not a *heading* [x] snake_case_name\n\n\n1. #tag <b>", place: { quote: "q" }, url: "https://www.example.com/a_(b)" },
      "P.html",
      "P [1]",
    );
    expect(block).toBe(
      "> \\# Not a \\*heading\\* \\[x\\] snake_case_name\n>\n> 1\\. \\#tag \\<b>\n>\n> — [[P.html#quote=q|P  1]] ([example.com](https://www.example.com/a_%28b%29))",
    );
    expect(parseMetadata(block).tags).toHaveLength(0);
  });
  it("of a PDF have no line breaks", () => {
    const block = quoteBlock({ path: "P.pdf", text: "An exam-\nple of\nNorth-\nSouth", place: { page: 2 } }, "P.pdf", "P");
    expect(block).toBe("> An example of North- South\n>\n> — [[P.pdf#page=2|P]], p. 2");
  });
  it("go after the paragraph with the cursor, or to the end", () => {
    const put = (note: string, cursor: number) => {
      const { at, insert } = placeBlock(note, cursor, "> Q");
      return note.slice(0, at) + insert + "|" + note.slice(at);
    };
    expect(put("", 0)).toBe("> Q\n\n|");
    expect(put("text", 0)).toBe("text\n\n> Q\n\n|");
    expect(put("one\ntwo\n\nthree", 2)).toBe("one\ntwo\n\n> Q\n\n|\n\nthree");
    expect(put("one\n\n", 5)).toBe("one\n\n> Q\n\n|");
    expect(put("---\na: b\n---\ntext", 5)).toBe("---\na: b\n---\ntext\n\n> Q\n\n|");
  });
});

group("a page that can be read", () => {
  it("has nothing active in it", () => {
    const html = safePage(
      `<!doctype html><head><base href="https://x.y/"><meta http-equiv=refresh content="0;url=https://x.y"><script>1</script></head><body onload="1"><a href=" java\nscript:1">a</a><a href="https://x.y/">b</a><a href="#c" target="_blank">c</a><iframe src="x"></iframe><noscript>no js</noscript></body>`,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc.querySelector("script, iframe, [onload], [http-equiv=refresh]")).toBeNull();
    expect(doc.head.firstElementChild!.getAttribute("content")).toContain("default-src 'none'");
    const [a, b, c] = doc.querySelectorAll("a");
    expect(a.hasAttribute("href")).toBe(false);
    expect(b.getAttribute("rel")).toContain("noopener");
    expect(c.hasAttribute("target")).toBe(false);
    expect(doc.body.textContent).toContain("no js");
  });
  it("is read in its own encoding", () => {
    expect(decodePage(new Uint8Array([...new TextEncoder().encode('<meta charset="windows-1252">'), 0xe9]))).toContain("é");
    expect(decodePage(new TextEncoder().encode('<meta charset="nonsense">é'))).toContain("é");
  });
});

group("two panes", () => {
  const leaf = (id: string) => ({ id, path: `${id}.md`, mode: "source" as const, history: [], index: 0 });
  const start = { leaves: [leaf("a"), leaf("b"), leaf("c")], activeId: "a" };
  it("follow the tabs", () => {
    let l = settle(showBeside(start, "a", leaf("b")));
    expect(shown(l)).toEqual({ main: "a", side: "b" });
    l = settle({ ...l, activeId: "c" });
    expect(shown(l)).toEqual({ main: "c", side: "b" });
    l = settle({ ...l, activeId: "b" });
    expect(shown(l)).toEqual({ main: "c", side: "b" });
    expect(otherPane(l, "b")?.id).toBe("c");
    // From the second pane, something new goes to the first one.
    l = settle(showBeside(l, "b", leaf("d")));
    expect(shown(l)).toEqual({ main: "d", side: "b" });
    expect(l.leaves.map((x) => x.id)).toEqual(["a", "b", "d", "c"]);
  });
  it("close with their tabs", () => {
    const l = settle(showBeside(start, "a", leaf("b")));
    expect(shown(settle({ ...l, leaves: l.leaves.filter((x) => x.id !== "b") }))).toEqual({ main: "a", side: null });
    expect(shown(settle({ ...l, leaves: l.leaves.filter((x) => x.id !== "a"), activeId: "b" }))).toEqual({ main: "c", side: "b" });
    expect(shown(settle({ ...l, leaves: [leaf("b")], activeId: "b" }))).toEqual({ main: "b", side: null });
  });
});
