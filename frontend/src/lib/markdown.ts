import DOMPurify from "dompurify";
import { Marked, type Token, type Tokens } from "marked";
import { api } from "@/lib/api";
import { isOn } from "@/lib/features";
import { calculateAll, type Result } from "@/lib/formulas";
import { notesOf } from "@/lib/otherNotes";
import { type Around, readTableName } from "@/lib/tableNames";
import { type Field, fieldClass, fieldsIn, shownValue, SIGNS } from "@/lib/tasks/fields";
import { parseLinktext, slugifyHeading } from "@/lib/vault/metadata";
import { isImage, isMarkdown, isSound, stem } from "@/lib/vault/paths";

/** What rendering needs to know about the vault around a note. `VaultStore` is one; public pages use a small stand-in. */
export interface RenderVault {
  id?: string;
  getFirstLinkpathDest(linkpath: string, sourcePath: string): { path: string } | undefined;
  cachedRead(path: string): string | undefined;
  /** The locked folder that a file is in. */
  lockOf?(path: string): string | null;
  /** Where to load an image from. */
  fileUrl?(path: string): string;
  /** Where a link to a file leads on a page that is not the app. */
  linkTo?(path: string): string;
  /** Links into the vault, tags and tasks cannot be used (public pages). */
  readOnly?: boolean;
}

const fileUrl = (vault: RenderVault, path: string) => vault.fileUrl?.(path) ?? api.files.rawUrl(vault.id ?? "", path);

/** DOMPurify's own list, and blob: for pictures from locked folders, which are decrypted in the browser. */
const ALLOWED_ADDRESSES = /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

interface WikiToken extends Tokens.Generic {
  embed: boolean;
  target: string;
}

/** The cells of tables with a formula show their result. */
function showResults(tokens: Token[], around: Around) {
  // Tables in quotes and lists are not counted: see findTables.
  const found = tokens.flatMap((token, i) => (token.type === "table" ? [{ table: token as Tokens.Table, above: tokens[i - 1]?.type === "html" ? tokens[i - 1].raw : "" }] : []));
  const cells = found.map(({ table }) => [table.header, ...table.rows]);
  const results = calculateAll(found.map(({ table, above }, i) => ({ align: table.align, rows: cells[i].map((r) => r.map((cell) => cell.text)), name: readTableName(above.trimEnd().split("\n").at(-1)!) })), around);
  results.forEach((ofTable, i) => {
    for (const [at, result] of ofTable) {
      const [row, column] = at.split(",").map(Number);
      const cell = cells[i][row][column];
      cell.tokens = [{ type: "result", raw: cell.text, result }];
    }
  });
}

/** No field is longer, and a long text is not looked through again for each. */
const LONGEST_FIELD = 200;
const FIELD = new RegExp(String.raw`(?<![^\s,(])[${SIGNS}]\p{L}+:`, "u");
const COMMA_BEFORE_FIELD = new RegExp(String.raw`^\s*,(?=\s*[${SIGNS}]\p{L}+:)`, "u");

const OWN_TASK = /^\s*(?:[-*+]|\d+[.)])[ \t]+\[(?:([ xX])\][ \t]*(?:\n|$)|(\/)\](?=\s|$))/;

/**
 * Renders a note for reading view, with Obsidian's markdown flavour:
 * [[wikilinks]], ![[embeds]], #tags, ==highlights== and > [!callouts].
 * Output is sanitised with DOMPurify: notes are user content and are rendered into the app's own origin.
 */
export function renderMarkdown(source: string, sourcePath: string, vault: RenderVault): string {
  const marked = new Marked({ gfm: true, breaks: false });

  marked.use({
    hooks: {
      processAllTokens(tokens) {
        if (isOn("formulas")) showResults(tokens, { path: sourcePath, notes: notesOf(vault) });
        return tokens;
      },
    },
    extensions: [
      {
        name: "result",
        renderer(token) {
          const { text, isError } = token.result as Result;
          return `<span class="${isError ? "cell-mistake" : "cell-result"}" title="${escape(token.raw)}">${escape(text)}</span>`;
        },
      },
      {
        name: "wikilink",
        level: "inline",
        start: (src: string) => src.match(/!?\[\[/)?.index,
        tokenizer(src: string) {
          const m = /^(!?)\[\[([^\]\n]+?)\]\]/.exec(src);
          if (m) return { type: "wikilink", raw: m[0], embed: !!m[1], target: m[2] } as WikiToken;
          return undefined;
        },
        renderer(token) {
          const { embed, target } = token as WikiToken;
          const { path, subpath, alias } = parseLinktext(target);
          const dest = vault.getFirstLinkpathDest(path, sourcePath);
          const label = escape(alias ?? (path ? path + subpath.replace("#", " > ") : subpath.slice(1)));

          if (embed && dest && isImage(dest.path)) {
            const width = alias && /^\d+(x\d+)?$/.test(alias) ? ` width="${alias.split("x")[0]}"` : "";
            return `<span class="internal-embed image-embed"><img src="${escape(fileUrl(vault, dest.path))}" alt="${escape(stem(dest.path))}"${width}></span>`;
          }
          if (embed && dest && isSound(dest.path)) {
            return `<audio class="internal-embed audio-embed" controls preload="metadata" src="${escape(fileUrl(vault, dest.path))}" title="${escape(stem(dest.path))}"></audio>`;
          }
          if (embed && dest && isMarkdown(dest.path) && !vault.linkTo) {
            const text = vault.cachedRead(dest.path) ?? "";
            return `<div class="internal-embed markdown-embed"><div class="markdown-embed-title">${escape(stem(dest.path))}</div>${renderEmbedded(text, dest.path, vault)}</div>`;
          }
          if (dest && vault.linkTo) return `<a class="internal-link" href="${escape(vault.linkTo(dest.path))}">${label}</a>`;
          if (vault.readOnly) return `<span class="private-link">${label}</span>`;
          const cls = dest ? "internal-link" : "internal-link is-unresolved";
          return `<a class="${cls}" data-href="${escape(path + subpath)}" href="#">${label}</a>`;
        },
      },
      {
        name: "tag",
        level: "inline",
        start: (src: string) => src.match(/(^|\s)#[^\s#]/)?.index,
        tokenizer(src: string) {
          const m = /^#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/u.exec(src);
          if (m) return { type: "tag", raw: m[0], text: m[1] };
          return undefined;
        },
        renderer: (token) =>
          vault.readOnly
            ? `<span class="tag">#${escape(token.text)}</span>`
            : `<a class="tag" data-tag="#${escape(token.text)}" href="#">#${escape(token.text)}</a>`,
      },
      {
        name: "field",
        level: "inline",
        start: (src: string) => src.match(FIELD)?.index,
        tokenizer(src: string) {
          const field = fieldsIn(src.slice(0, LONGEST_FIELD)).find((f) => f.from === 0);
          if (!field) return undefined;
          // The labels are apart from each other without a comma.
          const comma = COMMA_BEFORE_FIELD.exec(src.slice(field.to))?.[0] ?? "";
          return { type: "field", raw: src.slice(0, field.to) + comma, field };
        },
        renderer(token) {
          const field = token.field as Field;
          return `<span class="${fieldClass(field)}"><span class="task-field-name">${escape(field.name)}</span>${escape(shownValue(field))}</span>`;
        },
      },
      {
        name: "highlight",
        level: "inline",
        start: (src: string) => src.indexOf("=="),
        tokenizer(src: string) {
          const m = /^==(?!\s)([^=\n]+?)==/.exec(src);
          if (m) return { type: "highlight", raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
          return undefined;
        },
        renderer(token) {
          return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
        },
      },
    ],
    renderer: {
      heading({ tokens, depth, text }) {
        return `<h${depth} data-heading="${escape(text)}" id="${escape(slugifyHeading(text))}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      blockquote({ tokens }) {
        const first = tokens[0];
        const callout =
          first?.type === "paragraph" ? /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)/.exec((first as Tokens.Paragraph).text) : null;
        if (!callout) return `<blockquote>${this.parser.parse(tokens)}</blockquote>`;

        const [line, type, , title] = callout;
        const paragraph = first as Tokens.Paragraph;
        const rest = paragraph.text.slice(line.length).replace(/^\n/, "");
        const body = [
          ...(rest ? [{ ...paragraph, text: rest, raw: rest, tokens: marked.Lexer.lexInline(rest) }] : []),
          ...tokens.slice(1),
        ];
        const name = type.toLowerCase();
        const heading = title || name.charAt(0).toUpperCase() + name.slice(1);
        return `<div class="callout" data-callout="${escape(name)}"><div class="callout-title">${escape(heading)}</div><div class="callout-content">${this.parser.parse(body as Tokens.Generic[])}</div></div>`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
          return `<a class="external-link" href="${escape(href)}" target="_blank" rel="noopener noreferrer"${title ? ` title="${escape(title)}"` : ""}>${text}</a>`;
        }
        const dest = vault.linkTo && vault.getFirstLinkpathDest(decodeSafe(href), sourcePath);
        if (dest) return `<a class="internal-link" href="${escape(vault.linkTo!(dest.path))}">${text}</a>`;
        if (vault.readOnly) return `<span class="private-link">${text}</span>`;
        return `<a class="internal-link" data-href="${escape(decodeSafe(href))}" href="#">${text}</a>`;
      },
      image({ href, text }) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return `<img src="${escape(href)}" alt="${escape(text)}">`;
        const dest = vault.getFirstLinkpathDest(decodeSafe(href), sourcePath);
        return dest ? `<img src="${escape(fileUrl(vault, dest.path))}" alt="${escape(text)}">` : "";
      },
      listitem(item) {
        // A box without a text, and one that was begun, are tasks here and in the editor. Marked leaves them as text, and then the wrong box would be ticked.
        const own = item.task ? null : OWN_TASK.exec(item.raw);
        const [first, ...others] = item.tokens;
        if (own && (first?.type === "text" || first?.type === "paragraph")) {
          const sign = own[2] ?? (own[1] === " " ? " " : "x");
          const checked = sign === "x";
          const text = (first as Tokens.Text).text.replace(/^\[[ xX/]\]\s*/, "");
          const rest = [{ ...first, text, raw: text, tokens: marked.Lexer.lexInline(text) }, ...others];
          return `<li class="task-list-item${checked ? " is-checked" : ""}" data-task="${sign}">${this.parser.renderer.checkbox({ type: "checkbox", raw: "", checked })}${this.parser.parse(rest as Tokens.Generic[])}</li>\n`;
        }
        const body = this.parser.parse(item.tokens);
        if (!item.task) return `<li>${body}</li>\n`;
        return `<li class="task-list-item${item.checked ? " is-checked" : ""}" data-task="${item.checked ? "x" : " "}">${body}</li>\n`;
      },
      checkbox({ checked }) {
        return `<input type="checkbox" class="task-list-item-checkbox"${checked ? " checked" : ""}${vault.readOnly ? " disabled" : ""}> `;
      },
    },
  });

  const body = stripFrontmatter(source);
  const html = marked.parse(body, { async: false }) as string;
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ["target", "data-href", "data-tag", "data-heading", "data-callout", "data-task"],
    ALLOWED_URI_REGEXP: ALLOWED_ADDRESSES,
  });
}

/** One line of a note, or some, without a paragraph around it: a cell of a table. */
export function renderInline(source: string, sourcePath: string, vault: RenderVault): string {
  // Only what is in a line: a cell that begins with "#" or "-" is not a heading or a list.
  const text = source.split("\n").map((line) => line.replace(/^(\s*)([#>+-]|\d+(?=[.)]))/, (_, space: string, sign: string) => `${space}${/\d/.test(sign) ? `${sign}\\` : `\\${sign}`}`));
  return renderMarkdown(text.join("<br>"), sourcePath, vault).trim().replace(/^<p>([\s\S]*)<\/p>$/, "$1");
}

/**
 * Renders an AI's answer. Nothing in it may load by itself: a note with hidden instructions could otherwise make the AI
 * write an image address that carries the user's notes to someone else's server.
 */
export function renderAnswer(source: string, vault: RenderVault): string {
  return DOMPurify.sanitize(renderMarkdown(source.replace(/!(?=\[)/g, ""), "", vault), {
    ADD_ATTR: ["target", "data-href", "data-tag", "data-heading", "data-callout", "data-task"],
    FORBID_TAGS: ["img", "picture", "source", "video", "audio", "svg", "math", "style", "form", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "src", "srcset", "poster", "background", "id"],
  });
}

let embedDepth = 0;
function renderEmbedded(text: string, path: string, vault: RenderVault) {
  if (embedDepth > 2) return "";
  embedDepth++;
  try {
    return renderMarkdown(text, path, vault);
  } finally {
    embedDepth--;
  }
}

function stripFrontmatter(source: string) {
  if (!source.startsWith("---")) return source;
  const end = source.indexOf("\n---", 3);
  if (end < 0) return source;
  const after = source.indexOf("\n", end + 4);
  return after < 0 ? "" : source.slice(after + 1);
}

function decodeSafe(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
