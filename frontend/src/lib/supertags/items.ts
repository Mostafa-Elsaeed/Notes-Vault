// The notes with a tag, and how the views arrange them.

import type { CachedMetadata } from "@/lib/vault/metadata";
import { stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { dayOf, type Properties, textOf, type Value, valueOf } from "./properties";
import { type Field, hasTag } from "./schema";

export interface Item {
  path: string;
  title: string;
  mtime: number;
  properties: Properties;
  embeds: CachedMetadata["embeds"];
}

/** Locked folders are left out, as in the list of tags. */
export function itemsOf(vault: VaultStore, tag: string): Item[] {
  return vault
    .getMarkdownFiles()
    .filter((f) => !vault.lockOf(f.path) && hasTag(vault.getFileCache(f.path), tag))
    .map((f) => {
      const meta = vault.getFileCache(f.path)!;
      return { path: f.path, title: stem(f.path), mtime: f.mtime, properties: meta.frontmatter ?? {}, embeds: meta.embeds };
    });
}

export const matches = (item: Item, fields: Field[], filter: string) => {
  const text = [item.title, ...fields.map((f) => textOf(valueOf(f, item.properties)))].join("\n").toLowerCase();
  return filter.toLowerCase().split(/\s+/).every((word) => text.includes(word));
};

/** By the title, the last change, or a field. */
export interface Order {
  by: string;
  down: boolean;
}
export const BY_TITLE = "";
export const BY_CHANGE = "*";

export function sorted(items: Item[], order: Order, fields: Field[]): Item[] {
  const byTitle = (a: Item, b: Item) => a.title.localeCompare(b.title, undefined, { numeric: true });
  const turn = order.down ? -1 : 1;
  if (order.by === BY_CHANGE) return [...items].sort((a, b) => turn * (a.mtime - b.mtime) || byTitle(a, b));
  const field = fields.find((f) => f.name === order.by);
  if (!field) return [...items].sort((a, b) => turn * byTitle(a, b));
  const place = (value: Value) => (field.type === "select" ? (field.options ?? []).indexOf(textOf(value)) : -1);
  return [...items].sort((a, b) => {
    const x = valueOf(field, a.properties);
    const y = valueOf(field, b.properties);
    // Without a value: at the end, whichever way.
    if (x === null || y === null) return x === y ? byTitle(a, b) : x === null ? 1 : -1;
    const [p, q] = [place(x), place(y)];
    const difference =
      p >= 0 && q >= 0 ? p - q : typeof x === "number" && typeof y === "number" ? x - y : textOf(x).localeCompare(textOf(y), undefined, { numeric: true });
    return turn * difference || byTitle(a, b);
  });
}

export interface Column {
  /** null for the notes without a value */
  value: Value;
  name: string;
  items: Item[];
}

/** Fields whose values can be the columns of a board. */
export const canGroup = (field: Field) => field.type === "select" || field.type === "checkbox" || field.type === "rating";

export function columnsOf(items: Item[], field: Field): Column[] {
  const known: Value[] = field.type === "checkbox" ? [false, true] : field.type === "rating" ? [1, 2, 3, 4, 5] : [...new Set(field.options ?? [])];
  const columns: Column[] = known.map((value) => ({ value, name: field.type === "rating" ? "★".repeat(value as number) : textOf(value), items: [] }));
  const none: Column = { value: null, name: `No ${field.name}`, items: [] };
  for (const item of items) {
    const value = valueOf(field, item.properties) ?? (field.type === "checkbox" ? false : null);
    if (value === null) {
      none.items.push(item);
      continue;
    }
    let column = columns.find((c) => textOf(c.value).toLowerCase() === textOf(value).toLowerCase());
    // Written into the note by hand.
    if (!column) columns.push((column = { value, name: textOf(value), items: [] }));
    column.items.push(item);
  }
  return field.type === "checkbox" ? columns : [none, ...columns];
}

const pad = (n: number) => String(n).padStart(2, "0");
/** In the time zone of the device, unlike toISOString */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The days on the page of a month, in whole weeks. @param firstDay 0 for Sunday */
export function monthDays(year: number, month: number, firstDay: number): Date[] {
  const before = (new Date(year, month, 1).getDay() - firstDay + 7) % 7;
  const weeks = Math.ceil((before + new Date(year, month + 1, 0).getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(year, month, 1 - before + i));
}

/** 0 for Sunday. Saturday in much of the Arab world, Sunday in America, Monday in Europe. */
export function firstWeekday(language: string) {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

export function byDay(items: Item[], field: Field) {
  const days = new Map<string, Item[]>();
  const undated: Item[] = [];
  for (const item of items) {
    const day = dayOf(valueOf(field, item.properties));
    if (!day) undated.push(item);
    else if (days.has(day)) days.get(day)!.push(item);
    else days.set(day, [item]);
  }
  return { days, undated };
}

/** Where a note's picture is: its first picture field, or else the first picture in the text. */
export function pictureOf(item: Item, fields: Field[], vault: Pick<VaultStore, "getFirstLinkpathDest" | "fileUrl">, isImage: (path: string) => boolean) {
  const candidates = [
    ...fields.filter((f) => f.type === "image").map((f) => textOf(valueOf(f, item.properties))),
    ...item.embeds.map((e) => e.link),
  ];
  for (const text of candidates) {
    if (/^https?:\/\//i.test(text)) return text;
    const name = text.replace(/^!?\[\[([^\]|#]*).*$/, "$1").trim();
    const file = name ? vault.getFirstLinkpathDest(name, item.path) : undefined;
    if (file && isImage(file.path)) return vault.fileUrl(file.path);
  }
  return null;
}
