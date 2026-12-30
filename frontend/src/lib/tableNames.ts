// Names of tables, with which a formula in one table uses the cells of another: "=Cards!C5". A table without a name is "Table1".

import type { Table } from "@/lib/tables";

/** A note as formulas see it. */
export interface Note {
  path: string;
  tables: Table[];
}
/** The other notes of the vault, for "=[Note1].[Cards]!C5". */
export interface Notes {
  /** By the name that is written in the note `from`. A text says why its tables cannot be used. */
  find: (name: string, from: string) => Note | string;
  /** Those with a table, and how each is called in the note `from`. */
  list?: (from: string) => string[];
}
/** What is around the tables of a note. Without it, formulas know only their own note. */
export interface Around {
  path?: string;
  notes?: Notes;
}

/** One table among those of its note. */
export interface Among extends Around {
  tables: Table[];
  at: number;
}
export const alone = (table: Table): Among => ({ tables: [table], at: 0 });
/** The tables of the note with another one in the place of this. */
export const withOwn = ({ tables, at }: Among, table: Table): Table[] => tables.map((t, i) => (i === at ? table : t));

const LONGEST = 60;
/** The line above a table with its name. Other apps show nothing for a comment. */
const LINE = /^ {0,3}<!--\s*table:\s*(.*?)\s*-->\s*$/i;
export const readTableName = (line: string) => LINE.exec(line)?.[1] || undefined;
export const tableNameLine = (name: string) => `<!-- table: ${name} -->`;

/** Without the signs that mean something in a formula, a table or a comment. */
export const cleanName = (text: string) => text.replace(/[[\]!|<>"]/g, "").replace(/--+/g, "-").replace(/\s+/g, " ").trim().slice(0, LONGEST).trim();
const same = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();
const NUMBERED = /^table ?(\d+)$/;

/** Which table a name is about, or -1. All have a number, too. */
export function findByName(tables: Table[], name: string): number {
  const at = tables.findIndex((t) => t.name && same(t.name) === same(name));
  if (at >= 0) return at;
  const number = Number(NUMBERED.exec(same(name))?.[1] ?? 0);
  return number <= tables.length ? number - 1 : -1;
}
/** Whether a table can have this name: another one may have it, and "Table2" is always the second. */
export const isFreeName = ({ tables, at }: Among, name: string) => !NUMBERED.test(same(name)) && !tables.some((t, i) => i !== at && t.name && same(t.name) === same(name));

const hasOwnName = (tables: Table[], at: number) => !!tables[at].name && findByName(tables, tables[at].name!) === at;
/** For people. */
export const tableTitle = (tables: Table[], at: number) => (hasOwnName(tables, at) ? tables[at].name! : `Table${at + 1}`);
/** For a formula, with the "!" before the cell. */
export function tableWord(tables: Table[], at: number): string {
  const title = tableTitle(tables, at);
  return `${/^[\p{L}\p{M}\p{N}_]+$/u.test(title) ? title : `[${title}]`}!`;
}
/** The name of a table at the start of a text, with its "!". Not "a != b". */
export const TABLE_WORD = /^(?:\[([^\]]*)\]|([\p{L}\p{N}_](?:[\p{L}\p{M}\p{N}_ ]*[\p{L}\p{M}\p{N}_])?))!(?!=)/u;
/** The name of a note at the start of a text, with the "." before the name of its table. */
export const NOTE_WORD = /^(?:\[([^\]]*)\]|([\p{L}_][\p{L}\p{M}\p{N}_]*))\.(?=(?:\[[^\]]*\]|[\p{L}\p{N}_][\p{L}\p{M}\p{N}_ ]*)!(?!=))/u;
/** For a formula, with the "." after it. */
export const noteWord = (name: string) => `[${name}].`;
/** Brackets and bars would end the name. */
export const isNoteWord = (name: string) => !!name && !/[[\]|]/.test(name);
