// A place in a saved page or PDF, as the end of a link in a note: [[Paper.pdf#page=3&quote=first words&end=last words|Paper]].
// The links in the notes are all there is: they are also what gets highlighted in the page.

import { parseLinktext } from "@/lib/vault/metadata";
import { extension, key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

export interface Place {
  /** In a PDF, counted from 1. */
  page?: number;
  /** The passage, or only its first words when `end` has its last ones. */
  quote?: string;
  end?: string;
  /** Which of several passages that begin the same way, counted from 1. */
  nth?: number;
}

export const isPdf = (path: string) => extension(path) === "pdf";
/** Files that can be quoted from. */
export const isSource = (path: string) => isPdf(path) || /^html?$/.test(extension(path));

/** What would end the link, or mean something in Markdown. Letters of all languages stay readable. */
const escape = (text: string) => text.replace(/[%[\]|#&^<>`*_=~$\\":@!]|\s/g, (c) => (c === " " ? c : `%${c.charCodeAt(0) < 128 ? c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0") : "20"}`));

export function formatPlace({ page, quote, end, nth }: Place) {
  const parts = [page && `page=${page}`, quote && `quote=${escape(quote)}`, end && `end=${escape(end)}`, nth && nth > 1 && `nth=${nth}`];
  return `#${parts.filter(Boolean).join("&")}`;
}

/** Reads the part of a link after the file name; null when it is something else, like a heading. */
export function parsePlace(subpath: string): Place | null {
  if (!/^#(?:page|quote)=/.test(subpath)) return null;
  const values = new Map<string, string>();
  for (const part of subpath.slice(1).split("&")) {
    const at = part.indexOf("=");
    if (at > 0) values.set(part.slice(0, at), decode(part.slice(at + 1)));
  }
  const count = (name: string) => {
    const n = Number(values.get(name));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const place: Place = { page: count("page"), quote: values.get("quote") || undefined, end: values.get("end") || undefined, nth: count("nth") };
  return place.page || place.quote ? place : null;
}

function decode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const LONGEST = 100;
const PART = 45;

/** Short enough for a link: the whole passage, or its first and last words. */
export function shorten(text: string): Pick<Place, "quote" | "end"> {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= LONGEST) return { quote: flat };
  const start = flat.slice(0, PART + 1);
  const end = flat.slice(-PART - 1);
  const cut = (s: string) => s.replace(/[\uD800-\uDBFF]$/, "").replace(/^[\uDC00-\uDFFF]/, "");
  return {
    quote: cut(start.includes(" ") ? start.slice(0, start.lastIndexOf(" ")) : start.slice(0, PART)),
    end: cut(end.includes(" ") ? end.slice(end.indexOf(" ") + 1) : end.slice(-PART)),
  };
}

export interface Citation {
  /** The note with the quote. */
  note: string;
  /** The link as it is written there. */
  link: string;
  place: Place;
}

/** Every passage of a file that notes link to. */
export function citations(vault: Pick<VaultStore, "getBacklinks" | "getFileCache" | "getFirstLinkpathDest">, path: string): Citation[] {
  return vault.getBacklinks(path).flatMap(({ source }) =>
    (vault.getFileCache(source)?.links ?? []).flatMap((link) => {
      const place = parsePlace(parseLinktext(link.link).subpath);
      const target = place && vault.getFirstLinkpathDest(link.link, source);
      return target && key(target.path) === key(path) ? [{ note: source, link: link.link, place }] : [];
    }),
  );
}
