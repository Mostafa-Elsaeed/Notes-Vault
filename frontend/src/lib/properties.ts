// Changing single properties of a note, without touching anything else in it.

import { stringify } from "yaml";
import { FRONTMATTER } from "@/lib/ai";

export type Value = string | number | boolean | string[] | null;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const DATE = /^\d{4}-\d{2}-\d{2}/;
/** The day of a date that may have a time; null when it is something else. */
export const dayOf = (value: unknown) => (typeof value === "string" ? (DATE.exec(value)?.[0] ?? null) : null);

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
