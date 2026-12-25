// A supertag is a tag whose notes have the same fields. The fields' values are ordinary properties at the top of each
// note; only which fields there are is kept in a file of its own, in the vault like everything else.

import { stringify } from "yaml";
import { CONFIG_DIR } from "@/lib/vault/paths";
import type { CachedMetadata } from "@/lib/vault/metadata";

export const SUPERTAGS_FILE = `${CONFIG_DIR}/supertags.json`;

export type FieldType = "text" | "number" | "date" | "checkbox" | "select" | "rating" | "list" | "image";

export const FIELD_TYPES: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  checkbox: "Yes or no",
  select: "Choice",
  rating: "Rating",
  list: "List",
  image: "Picture",
};

export interface Field {
  /** Also the name of the property. */
  name: string;
  type: FieldType;
  /** For a choice, in the order of the columns on a board */
  options?: string[];
}

export interface Supertag {
  /** Without "#" */
  tag: string;
  fields: Field[];
  /** Where new notes go; empty for the top of the vault. */
  folder: string;
}

export const TEMPLATES: { name: string; tag: string; fields: Field[] }[] = [
  {
    name: "Books",
    tag: "book",
    fields: [
      { name: "author", type: "text" },
      { name: "status", type: "select", options: ["To read", "Reading", "Read"] },
      { name: "rating", type: "rating" },
      { name: "finished", type: "date" },
      { name: "cover", type: "image" },
    ],
  },
  {
    name: "Meetings",
    tag: "meeting",
    fields: [
      { name: "date", type: "date" },
      { name: "people", type: "list" },
      { name: "status", type: "select", options: ["Planned", "Done", "Cancelled"] },
    ],
  },
  {
    name: "Projects",
    tag: "project",
    fields: [
      { name: "status", type: "select", options: ["Idea", "Active", "Waiting", "Done"] },
      { name: "due", type: "date" },
      { name: "priority", type: "select", options: ["High", "Medium", "Low"] },
    ],
  },
  {
    name: "People",
    tag: "person",
    fields: [
      { name: "company", type: "text" },
      { name: "phone", type: "text" },
      { name: "birthday", type: "date" },
      { name: "photo", type: "image" },
    ],
  },
];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const texts = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : []);

/** Throws when the text is something else: then it must not be written over. */
export function parseSupertags(text: string): Supertag[] {
  if (!text.trim()) return [];
  const data: unknown = JSON.parse(text);
  if (!isObject(data) || !isObject(data.supertags)) throw new Error("This is not a list of supertags.");
  return Object.entries(data.supertags)
    .filter(([tag, value]) => tagProblem(tag) === null && isObject(value))
    .map(([tag, value]) => {
      const { fields, folder } = value as Record<string, unknown>;
      return {
        tag,
        folder: typeof folder === "string" ? folder : "",
        fields: (Array.isArray(fields) ? fields : [])
          .filter((f): f is Field => isObject(f) && typeof f.name === "string" && fieldProblem(f.name) === null)
          .map((f) => ({ name: f.name, type: f.type in FIELD_TYPES ? f.type : "text", ...(f.type === "select" ? { options: texts(f.options) } : {}) })),
      };
    })
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

export const writeSupertags = (all: Supertag[]) =>
  `${JSON.stringify({ supertags: Object.fromEntries(all.map(({ tag, fields, folder }) => [tag, { fields, folder }])) }, null, 2)}\n`;

/** What people type for a tag: "#To Read" is to-read. */
export const cleanTag = (text: string) => text.trim().replace(/^#+/, "").trim().replace(/\s+/g, "-").replace(/^\/+|\/+$/g, "");

export function tagProblem(tag: string) {
  if (!tag) return "Enter a tag.";
  return /^[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*$/u.test(tag) ? null : "A tag has only letters, numbers, - and _, and not only numbers.";
}

/** Names that every program reads the same way in a note's properties. */
export function fieldProblem(name: string) {
  if (!name.trim()) return "Every field needs a name.";
  if (/^tags?$/i.test(name)) return `"${name}" is taken: that is where the tags are.`;
  const simple = name.length <= 60 && /^\p{L}[\p{L}\p{M}\p{N}_ -]*$/u.test(name) && name === name.trim();
  return simple && stringify({ [name]: 1 }).startsWith(`${name}:`) ? null : `"${name}" cannot be the name of a field. Use letters, numbers and spaces.`;
}

/** Whether a tag is another one, or below it: #book/novel is a #book. Both without "#". */
export function isWithin(tag: string, parent: string) {
  const a = tag.toLowerCase();
  const b = parent.toLowerCase();
  return a === b || a.startsWith(`${b}/`);
}

export const hasTag = (meta: CachedMetadata | undefined, tag: string) => meta?.tags.some((t) => isWithin(t.tag.slice(1), tag)) ?? false;
