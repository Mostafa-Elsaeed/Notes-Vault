import { gfm } from "@joplin/turndown-plugin-gfm";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import { stringify } from "yaml";

// Turns a downloaded web page into a note: the article without menus and ads (the code behind Firefox's reader view),
// as Markdown. The page is only parsed, never shown, so nothing in it runs or loads.

export interface Article {
  url: string;
  title: string;
  author: string | null;
  site: string | null;
  /** YYYY-MM-DD */
  published: string | null;
  description: string | null;
  /** The article's HTML, with absolute addresses. */
  html: string;
  images: string[];
  /** Hardly any text: the page probably needs a sign-in, or scripts to show its content. */
  sparse: boolean;
}

const isWeb = (url: string) => /^https?:\/\//i.test(url);
const squeeze = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() || null;

export function extractArticle(pageHtml: string, url: string): Article {
  const doc = new DOMParser().parseFromString(pageHtml, "text/html");
  // Relative addresses count from the page's own <base>, which itself may be relative to the page.
  const own = doc.querySelector("base[href]")?.getAttribute("href");
  doc.querySelectorAll("base").forEach((b) => b.remove());
  const base = doc.createElement("base");
  base.href = resolve(own ?? "", url) ?? url;
  doc.head.prepend(base);

  doc.querySelectorAll("nav, dialog, [hidden]").forEach((e) => e.remove());
  const fallback = doc.cloneNode(true) as Document;
  const found = new Readability(doc, { keepClasses: true }).parse();
  const body = document.implementation.createHTMLDocument("").body;
  if (found?.content && squeeze(found.textContent)) {
    body.innerHTML = found.content;
  } else {
    fallback.querySelectorAll("script, style, noscript, template, header, footer, aside, form").forEach((e) => e.remove());
    body.innerHTML = fallback.body.innerHTML;
  }

  const images = new Set<string>();
  for (const img of body.querySelectorAll("img")) {
    const src = resolve(img.getAttribute("src") ?? "", base.href);
    // Tiny ones are counters and spacers; data: addresses are placeholders of images that load later.
    const tiny = ["width", "height"].some((side) => /^[0-3](px)?$/.test(img.getAttribute(side) ?? ""));
    if (!src || !isWeb(src) || tiny) {
      img.remove();
      continue;
    }
    img.setAttribute("src", src);
    images.add(src);
  }
  for (const a of body.querySelectorAll("a[href]")) {
    const href = resolve(a.getAttribute("href")!, base.href);
    if (href && /^(https?|mailto|tel):/i.test(href)) a.setAttribute("href", href);
    else a.removeAttribute("href");
    // An image that only links to a larger copy of itself, or to somewhere else, is just an image in a note.
    if (a.querySelector("img") && !squeeze(a.textContent)) a.replaceWith(...a.childNodes);
  }

  // Headings often link to themselves.
  const page = url.split("#")[0];
  for (const a of body.querySelectorAll(":is(h1, h2, h3, h4, h5, h6) a[href]")) {
    if (a.getAttribute("href")!.split("#")[0] === page) a.replaceWith(...a.childNodes);
  }
  // Markdown has no merged cells: empty ones take their place, so that every row has its columns.
  for (const cell of body.querySelectorAll("[colspan]")) {
    const extra = Math.min(Number(cell.getAttribute("colspan")) || 1, 50) - 1;
    cell.removeAttribute("colspan");
    for (let i = 0; i < extra; i++) cell.after(cell.cloneNode(false));
  }

  const host = new URL(url).hostname.replace(/^www\./, "");
  const published = /^\d{4}-\d{2}-\d{2}/.exec(found?.publishedTime ?? "")?.[0] ?? null;
  const author = squeeze(found?.byline);
  return {
    url,
    title: squeeze(found?.title) ?? squeeze(fallback.title) ?? host,
    author: author && author.length <= 200 && !isWeb(author) ? author : null,
    site: squeeze(found?.siteName) ?? host,
    published,
    description: squeeze(found?.excerpt)?.slice(0, 500) ?? null,
    html: body.innerHTML,
    images: [...images],
    sparse: (squeeze(body.textContent)?.length ?? 0) < 250,
  };
}

function resolve(href: string, base: string) {
  try {
    return new URL(href.trim(), base).href;
  } catch {
    return null;
  }
}

/** `saved` maps an image's address to its file in the vault; other images keep their address. */
export function toMarkdown(html: string, saved: Map<string, string> = new Map()): string {
  const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    hr: "---",
    emDelimiter: "*",
  });
  turndown.use(gfm);
  turndown.remove(["script", "style", "noscript", "template", "iframe", "object", "button"] as (keyof HTMLElementTagNameMap)[]);

  // Turndown escapes Markdown. These would mean something in a note only: tags, highlights, HTML and wikilinks' pipes.
  const escape = turndown.escape.bind(turndown);
  turndown.escape = (text) =>
    escape(text)
      .replace(/(^|\s)#(?=[\p{L}\p{N}_/-])/gu, "$1\\#")
      .replace(/==/g, "\\=\\=")
      .replace(/</g, "\\<");

  turndown.addRule("image", {
    filter: "img",
    replacement: (_content, node) => {
      const img = node as HTMLElement;
      const src = img.getAttribute("src") ?? "";
      const file = saved.get(src);
      if (file) return `![[${file}]]`;
      const alt = (squeeze(img.getAttribute("alt")) ?? "").replace(/[[\]\\]/g, "\\$&");
      return `![${alt}](${address(src)})`;
    },
  });
  turndown.addRule("link", {
    filter: (node) => node.nodeName === "A" && node.hasAttribute("href"),
    replacement: (content, node) => {
      const text = content.trim().replace(/\s*\n\s*/g, " ");
      return text ? `[${text}](${address((node as HTMLElement).getAttribute("href")!)})` : "";
    },
  });
  // "- item" instead of Turndown's "-   item".
  turndown.addRule("listItem", {
    filter: "li",
    replacement: (content, node) => {
      const parent = node.parentNode as HTMLElement | null;
      let marker = "- ";
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") ?? 1) || 1;
        marker = `${start + [...parent.children].filter((c) => c.nodeName === "LI").indexOf(node as Element)}. `;
      }
      const text = content.trim().replace(/\n(?=[^\n])/g, `\n${" ".repeat(marker.length)}`);
      return `${marker}${text}${node.nextSibling ? "\n" : ""}`;
    },
  });

  return turndown
    .turndown(html)
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** An address as it can stand between ( and ). */
const address = (url: string) => url.replace(/[\s()<>\\]/g, (c) => (c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c)));

/** The note, with the same properties as Obsidian's own web clipper. */
export function toNote(article: Article, title: string, today: string, saved?: Map<string, string>): string {
  const properties = {
    title,
    source: article.url,
    ...(article.author && { author: article.author }),
    ...(article.site && { site: article.site }),
    ...(article.published && { published: article.published }),
    created: today,
    ...(article.description && { description: article.description }),
    tags: ["clippings"],
  };
  return `---\n${stringify(properties, { lineWidth: 0 })}---\n\n${toMarkdown(article.html, saved)}\n`;
}

/** A title as a file name: without what files, or links to them, cannot contain. */
export function fileName(title: string) {
  const name = title
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s*[:|]\s+/g, " - ")
    .replace(/[*"\\<>:|?/[\]#^]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, "")
    .replace(/^[.\s-]+|[.\s-]+$/g, "");
  return name || "Web page";
}
