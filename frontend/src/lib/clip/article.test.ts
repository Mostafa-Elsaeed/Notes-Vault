import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../markdown";
import { publicVault } from "../publicVault";
import { parseMetadata } from "../vault/metadata";
import { validateName } from "../vault/paths";
import { extractArticle, fileName, toMarkdown, toNote } from "./article";

const text = "The river rose in the night, and by the morning the whole town was awake, watching it from the bridge. ".repeat(4);
const page = `<!doctype html><html lang="en"><head><title>High water | Daily</title>
  <meta property="og:title" content="High water: a report"><meta name="author" content="Sam Reed">
  <meta property="og:site_name" content="Daily"><meta property="article:published_time" content="2026-03-04T10:00:00Z"></head>
  <body><nav><a href="/">Home</a> Menu entry</nav><article><h1>High water: a report</h1>
  <p>${text}</p><h2>The bridge</h2><p>${text} <a href="../more?a=(1)">Read more</a></p>
  <figure><a href="/big.jpg"><img src="img/river.jpg" alt="The river"></a><figcaption>Seen from the bridge</figcaption></figure>
  <img src="https://count.example/p.gif" width="1" height="1"><p>${text}</p>
  <ul><li>First<ul><li>Inner</li></ul></li><li>Second</li></ul>
  <table><thead><tr><th>Day</th><th>Level</th></tr></thead><tbody><tr><td>Mon</td><td>3 m</td></tr></tbody></table>
  <pre><code>if (a &lt; b) { }</code></pre><p>${text}</p></article>
  <footer>Imprint line</footer><script>alert(1)</script></body></html>`;

describe("clipping a page", () => {
  const article = extractArticle(page, "https://www.daily.example/news/2026/water.html");

  it("finds the article and what is known about it", () => {
    expect(article).toMatchObject({ title: "High water: a report", author: "Sam Reed", site: "Daily", published: "2026-03-04", sparse: false });
    expect(article.html).not.toMatch(/Menu entry|Imprint line|alert/);
    expect(article.images).toEqual(["https://www.daily.example/news/2026/img/river.jpg"]);
  });

  it("writes clean Markdown", () => {
    const md = toMarkdown(article.html, new Map([[article.images[0], "Clippings/attachments/High water 1.jpg"]]));
    expect(md).toContain("## The bridge");
    expect(md).toContain("[Read more](https://www.daily.example/news/more?a=%281%29)");
    expect(md).toContain("![[Clippings/attachments/High water 1.jpg]]");
    expect(md).not.toContain("big.jpg");
    expect(md).toContain("Seen from the bridge");
    expect(md).toContain("- First\n  - Inner\n- Second");
    expect(md).toMatch(/\| Day \| Level \|\n\| -+ \| -+ \|\n\| Mon \| 3 m \|/);
    expect(md).toContain("```\nif (a < b) { }\n```");
  });

  it("keeps the address of an image that was not saved", () => {
    expect(toMarkdown(article.html)).toContain("![The river](https://www.daily.example/news/2026/img/river.jpg)");
  });

  it("puts properties at the top that survive any title", () => {
    const title = 'Say: "yes" # no';
    const note = toNote({ ...article, author: "A: B" }, title, "2026-12-24");
    expect(note.startsWith("---\n")).toBe(true);
    expect(parseMetadata(note).frontmatter).toMatchObject({ title, author: "A: B", source: article.url, created: "2026-12-24", tags: ["clippings"] });
  });

  it("falls back to the whole page", () => {
    const short = extractArticle("<title>Hi</title><nav>Menu</nav><div hidden>x</div><p>Just this.</p>", "https://a.example/");
    expect(short).toMatchObject({ title: "Hi", sparse: true });
    expect(toMarkdown(short.html)).toBe("Just this.");
  });

  it("copes with merged cells and headings that link to themselves", () => {
    const html = `<h2><a href="#top">Top</a></h2><p>${text}</p><table><tr><th colspan="2">Nile</th></tr><tr><td>Length</td><td>7,088 km</td></tr></table>`;
    const md = toMarkdown(extractArticle(html, "https://a.example/nile").html);
    expect(md).toContain("## Top\n");
    expect(md).toMatch(/\| Nile \| +\|\n\| --- \| --- \|\n\| Length \| 7,088 km \|/);
  });

  it("honours the page's own base address", () => {
    const based = extractArticle('<base href="/files/"><p>x <img src="a.png"></p>', "https://a.example/deep/page");
    expect(based.images).toEqual(["https://a.example/files/a.png"]);
  });
});

describe("text that would mean something in a note", () => {
  it("stays plain text", () => {
    const words = "Use #hashtag and [[Secret]] or ![[Secret]] with ==mark== and &lt;b&gt;bold&lt;/b&gt; *stars*";
    const md = toMarkdown(`<p>${words}</p>`);
    const meta = parseMetadata(md);
    expect([...meta.tags, ...meta.links, ...meta.embeds]).toEqual([]);
    const el = document.createElement("div");
    el.innerHTML = renderMarkdown(md, "", publicVault({}));
    expect(el.textContent!.trim()).toBe("Use #hashtag and [[Secret]] or ![[Secret]] with ==mark== and <b>bold</b> *stars*");
    expect(el.querySelectorAll("mark, b, em, .tag, .private-link")).toHaveLength(0);
  });
  it("drops links that run code", () => {
    const { html } = extractArticle('<p>Press <a href="javascript:alert(1)">here</a></p>', "https://a.example/");
    expect(toMarkdown(html)).toBe("Press here");
  });
});

describe("file names", () => {
  it.each([
    ["High water: a report", "High water - a report"],
    ["What/why? [draft] #1", "What why draft 1"],
    ["...", "Web page"],
    ["  .hidden ", "hidden"],
    ["مرحبا بالعالم", "مرحبا بالعالم"],
  ])("%s", (title, expected) => expect(fileName(title)).toBe(expected));

  it("are always allowed", () => {
    for (const title of ["a".repeat(99) + " b", "a".repeat(99) + "😀", "CON\u0007 x", "- x -"]) expect(validateName(fileName(title))).toBeNull();
  });
});
