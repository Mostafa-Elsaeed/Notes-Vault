// Reading and changing single properties of a note, without touching anything else in it.

import { stringify } from "yaml";
import { FRONTMATTER } from "@/lib/ai";
import type { Field } from "./schema";

export type Value = string | number | boolean | string[] | null;
export type Properties = Record<string, unknown>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const DATE = /^\d{4}-\d{2}-\d{2}/;
/** The day of a date that may have a time; null when it is something else. */
export const dayOf = (value: unknown) => (typeof value === "string" ? (DATE.exec(value)?.[0] ?? null) : null);

/** What a note has in a field; null when that is nothing. A value that does not fit the field comes as text. */
export function valueOf(field: Field, properties: Properties | undefined): Value {
  const name = Object.keys(properties ?? {}).find((k) => same(k, field.name));
  const raw = name === undefined ? undefined : properties![name];
  const list = (Array.isArray(raw) ? raw : [raw]).filter((v) => v !== undefined && v !== null && v !== "").map(String);
  if (field.type === "list") {
    const items = Array.isArray(raw) ? list : list.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
    return items.length ? items : null;
  }
  if (!list.length) return null;
  const text = list.join(", ");
  if (field.type === "checkbox") return /^(true|yes|on|1|x)$/i.test(text);
  if ((field.type === "number" || field.type === "rating") && Number.isFinite(Number(text))) return Number(text);
  return text;
}

/** A day from a date input, with the time that the old value had. */
export const onDay = (old: Value, day: string): Value => (day ? (dayOf(old) ? day + String(old).slice(10) : day) : null);

export function textOf(value: Value) {
  if (value === null) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

const isEmpty = (value: Value) => value === null || value === "" || (Array.isArray(value) && !value.length);

/** Sets a property, or takes it away when the value is empty. */
export function setProperty(note: string, name: string, value: Value): string {
  const eol = /\r?\n/.exec(note)?.[0] ?? "\n";
  const match = FRONTMATTER.exec(note);
  const clean = typeof value === "string" ? value.replace(/\s*\r?\n\s*/g, " ").trim() : value;
  const write = (key: string) => (isEmpty(clean) ? [] : stringify({ [key]: clean }, { lineWidth: 0 }).trimEnd().split("\n"));
  if (!match) return isEmpty(clean) ? note : ["---", ...write(name), "---", note].join(eol);

  const lines = (match[1] ?? "").split(/\r?\n/).slice(0, -1);
  const keyOf = (line: string) => /^(["']?)([^\s"'#-][^"':]*?)\1\s*:/.exec(line)?.[2];
  const at = lines.findIndex((l) => same(keyOf(l) ?? "", name));
  if (at < 0) lines.push(...write(name));
  else {
    // Its value goes on in the lines below that are further in, or items of a list.
    let end = at + 1;
    for (let i = end; i < lines.length && (/^(\s|-(\s|$))/.test(lines[i]) || !lines[i]); i++) if (lines[i].trim()) end = i + 1;
    lines.splice(at, end - at, ...write(keyOf(lines[at])!));
  }
  const rest = note.slice(match[0].length);
  if (!lines.some((l) => l.trim())) return rest;
  return ["---", ...lines, "---", rest].join(eol);
}

/** The text of a new note with a tag. */
export function newNoteText(tag: string, values: Record<string, Value>) {
  const filled = Object.entries(values).filter(([, v]) => !isEmpty(v));
  return `---\n${stringify({ tags: [tag], ...Object.fromEntries(filled) }, { lineWidth: 0 })}---\n\n`;
}
