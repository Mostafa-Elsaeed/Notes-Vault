// A small re-implementation of the data Obsidian's MetadataCache exposes (links, embeds, headings, tags,
// frontmatter, resolvedLinks), computed in the browser from the note text.

export interface Pos {
  line: number;
  col: number;
}

export interface LinkCache {
  /** Link target as written, without alias: "Note#Heading". */
  link: string;
  original: string;
  displayText?: string;
  position: Pos;
}

export interface HeadingCache {
  heading: string;
  level: number;
  position: Pos;
}

export interface TagCache {
  tag: string;
  position: Pos;
}

export interface CachedMetadata {
  links: LinkCache[];
  embeds: LinkCache[];
  headings: HeadingCache[];
  tags: TagCache[];
  frontmatter?: Record<string, unknown>;
}

const WIKILINK = /(!?)\[\[([^\]\n]+?)\]\]/g;
const MD_LINK = /(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/g;
const TAG = /(?:^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

/** Splits "target#heading|alias" into its parts. In a table the line is written as "\|". */
export function parseLinktext(text: string): { path: string; subpath: string; alias?: string } {
  const [target, alias] = splitOnce(text.replace("\\|", "|"), "|");
  const [path, sub] = splitOnce(target, "#");
  return { path: path.trim(), subpath: sub !== undefined ? `#${sub.trim()}` : "", alias: alias?.trim() };
}

function splitOnce(text: string, sep: string): [string, string | undefined] {
  const i = text.indexOf(sep);
  return i < 0 ? [text, undefined] : [text.slice(0, i), text.slice(i + 1)];
}

function parseFrontmatter(lines: string[]): { data?: Record<string, unknown>; end: number } {
  if (lines[0]?.trim() !== "---") return { end: 0 };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end < 0) return { end: 0 };

  // Intentionally tiny YAML subset: "key: value", "key: [a, b]" and "key:\n  - item".
  const data: Record<string, unknown> = {};
  let listKey: string | null = null;
  for (const raw of lines.slice(1, end)) {
    const item = raw.match(/^\s*-\s+(.*?)\s*$/);
    if (item && listKey) {
      (data[listKey] as unknown[]).push(unquote(item[1]));
      continue;
    }
    const pair = raw.match(/^([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ -]*?)\s*:\s*(.*?)\s*$/u);
    if (!pair) continue;
    const [, name, value] = pair;
    if (value === "") {
      data[name] = [];
      listKey = name;
    } else if (value.startsWith("[") && value.endsWith("]")) {
      data[name] = value.slice(1, -1).split(",").map((v) => unquote(v.trim())).filter(Boolean);
      listKey = null;
    } else {
      data[name] = unquote(value);
      listKey = null;
    }
  }
  return { data, end: end + 1 };
}

function unquote(v: string) {
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (!/^".*"$/.test(v)) return v;
  try {
    return String(JSON.parse(v));
  } catch {
    return v.slice(1, -1);
  }
}

export function parseMetadata(content: string): CachedMetadata {
  const lines = content.split(/\r?\n/);
  const meta: CachedMetadata = { links: [], embeds: [], headings: [], tags: [] };
  const { data, end } = parseFrontmatter(lines);
  if (data) {
    meta.frontmatter = data;
    const fmTags = data.tags ?? data.tag;
    for (const t of Array.isArray(fmTags) ? fmTags : typeof fmTags === "string" ? fmTags.split(/[\s,]+/) : []) {
      if (typeof t === "string" && t) meta.tags.push({ tag: `#${t.replace(/^#/, "")}`, position: { line: 0, col: 0 } });
    }
  }

  let fence: string | null = null;
  for (let line = end; line < lines.length; line++) {
    const text = lines[line];
    const fenceMatch = text.match(/^\s*(```|~~~)/);
    if (fenceMatch) {
      fence = fence === null ? fenceMatch[1] : fence === fenceMatch[1] ? null : fence;
      continue;
    }
    if (fence) continue;

    const visible = text.replace(/`[^`]*`/g, (m) => " ".repeat(m.length)); // ignore inline code

    const heading = visible.match(HEADING);
    if (heading) {
      meta.headings.push({ heading: heading[2], level: heading[1].length, position: { line, col: 0 } });
    }

    for (const m of visible.matchAll(WIKILINK)) {
      const { path, subpath, alias } = parseLinktext(m[2]);
      const entry: LinkCache = {
        link: path + subpath,
        original: m[0],
        displayText: alias ?? (path + subpath || m[2]),
        position: { line, col: m.index },
      };
      (m[1] ? meta.embeds : meta.links).push(entry);
    }

    for (const m of visible.matchAll(MD_LINK)) {
      const href = m[3];
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue; // external URL
      const decoded = safeDecode(href);
      const entry: LinkCache = { link: decoded, original: m[0], displayText: m[2], position: { line, col: m.index } };
      (m[1] ? meta.embeds : meta.links).push(entry);
    }

    for (const m of visible.matchAll(TAG)) {
      meta.tags.push({ tag: `#${m[1]}`, position: { line, col: m.index } });
    }
  }
  return meta;
}

function safeDecode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function slugifyHeading(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}
