// Formulas in the cells of tables: "=Limit-Remaining", "=B2-C2" or "=sum(Limit)". The note keeps the formula; what is shown is worked out.

import { type Among, alone, type Around, findByName, type Note, NOTE_WORD, type Notes, TABLE_WORD, tableWord, withOwn } from "@/lib/tableNames";
import type { Table } from "@/lib/tables";

/** What a cell with a formula shows. */
export interface Result {
  text: string;
  /** The text says what is wrong. */
  isError: boolean;
}

/** How a number is written goes along with it: money keeps its two decimals, and "26,000" its comma. */
interface Num {
  n: number;
  places: number;
  grouped: boolean;
}
type Value = Num | string | boolean | null;
type Work = () => Value;

class Mistake extends Error {}

const LONGEST = 500;
/** "==x==" is a highlight, and "=>" an arrow. */
export const isFormula = (text: string) => /^=\s*[\p{L}\p{N}_("[.+-]/u.test(text);

// ---------- cells ----------

/** 0 is "A", and 26 is "AA". */
export function columnLetter(column: number): string {
  return (column > 25 ? columnLetter(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + (column % 26));
}
const columnOf = (letters: string) => [...letters.toUpperCase()].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;
/** "B2". The head is row 1. */
export const cellName = (row: number, column: number) => `${columnLetter(column)}${row + 1}`;

/** A text without the signs of Markdown around words. */
const plain = (text: string) => text.replace(/\*\*|__|==|~~|`/g, "").replace(/\s+/g, " ").trim();
const nameOf = (text: string) => plain(text).toLowerCase();

const simple = (n: number): Num => ({ n, places: 0, grouped: false });

/** "26,000", "24.081,70", "$5" and "15%" are numbers, also with Arabic digits. */
export function readNumber(text: string): Num | null {
  const latin = text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/٬/g, ",")
    .replace(/٫/g, ".")
    .replace(/−/g, "-");
  const m = /^([+-]?)\s*(?:\p{Sc}|[A-Z]{3}\b)?\s*([+-]?)([\d.,]*\d)\s*(%?)\s*(?:\p{Sc}|[A-Z]{3})?$/u.exec(latin.trim());
  if (!m) return null;
  let digits = m[3];
  let grouped = false;
  if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(digits)) {
    digits = digits.replaceAll(",", "");
    grouped = true;
  } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(digits)) {
    digits = digits.replaceAll(".", "").replace(",", ".");
    grouped = true;
  } else if (/^\d+,\d+$/.test(digits)) digits = digits.replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  const n = Number(digits) * (m[1] === "-" || m[2] === "-" ? -1 : 1);
  return m[4] ? simple(n / 100) : { n, places: digits.split(".")[1]?.length ?? 0, grouped };
}

/** As people write it. What cannot be written exactly gets four decimals at most. */
function show(value: Value): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  // Computers add 0.1 and 0.2 to 0.30000000000000004.
  const n = Number(value.n.toPrecision(12)) || 0;
  const least = Math.min(value.places, 10);
  const tiny = n !== 0 && Math.abs(n) < 0.001;
  return n.toLocaleString("en-US", {
    useGrouping: value.grouped,
    ...(tiny ? { maximumSignificantDigits: 3 } : { minimumFractionDigits: least, maximumFractionDigits: Math.max(4, least) }),
  });
}

function toNumber(value: Value): Num {
  if (value === null) return simple(0);
  if (typeof value === "boolean") return simple(Number(value));
  if (typeof value !== "string") return value;
  const number = value.trim() ? readNumber(value) : simple(0);
  if (!number) throw new Mistake(`“${value.length > 20 ? `${value.slice(0, 20)}…` : value}” is not a number`);
  return number;
}
const toYes = (value: Value) => (typeof value === "string" ? !!value.trim() && !/^(no|false)$/i.test(value.trim()) : typeof value === "boolean" ? value : value !== null && value.n !== 0);

/** The result keeps the most decimals of the two only where that is exact: a share of something does not end in ".00". */
function combine(a: Num, b: Num, n: number, keep: boolean): Num {
  if (!Number.isFinite(n)) throw new Mistake("This number is too large");
  return { n, places: keep ? Math.max(a.places, b.places) : 0, grouped: a.grouped || b.grouped };
}

function compare(a: Value, b: Value): number {
  const number = (v: Value) => (typeof v === "string" ? (readNumber(v)?.n ?? null) : v === null ? null : toNumber(v).n);
  const [x, y] = [number(a), number(b)];
  const isText = (v: Value) => typeof v === "string";
  // An empty cell is 0 beside a number, and "" beside a text.
  if (x !== null && y !== null) return Math.sign(Number((x - y).toPrecision(12)));
  if (!isText(a) && !isText(b)) return Math.sign((x ?? 0) - (y ?? 0));
  return show(a).localeCompare(show(b), undefined, { sensitivity: "accent" });
}

// ---------- reading a formula ----------

type Token = { from: number; to: number } & (
  | { kind: "number"; value: Num }
  | { kind: "text"; value: string }
  // With `table` in another table of the note, or of another `note`, and with `prefix` as it is written there: "Cards!".
  // As a letter when it is not called by its name.
  | { kind: "column"; column: number; isLetter?: boolean; note?: Note; table?: number; prefix?: string }
  | { kind: "cell"; row: number; column: number; note?: Note; table?: number; prefix?: string }
  | { kind: "function"; name: string }
  | { kind: "sign"; sign: string }
  | { kind: "unknown"; message: string }
);

/** All values of a list, or of one cell. */
const TOTALS = {
  sum: (list: Num[]) => (list.length ? list.reduce((a, b) => combine(a, b, a.n + b.n, true)) : simple(0)),
  avg: (list: Num[]) => {
    if (!list.length) return null;
    const sum = TOTALS.sum(list) as Num;
    return { ...sum, n: sum.n / list.length };
  },
  min: (list: Num[]) => (list.length ? list.reduce((a, b) => (b.n < a.n ? b : a)) : null),
  max: (list: Num[]) => (list.length ? list.reduce((a, b) => (b.n > a.n ? b : a)) : null),
} satisfies Record<string, (list: Num[]) => Value>;

const atPlace = (work: (n: number) => number) => ([x, places]: Value[]) => {
  const { n, grouped } = toNumber(x);
  const by = 10 ** Math.max(-10, Math.min(10, Math.trunc(toNumber(places ?? null).n)));
  return { n: work(Number((n * by).toPrecision(14))) / by, places: 0, grouped };
};
const one = (work: (n: number) => number) => ([x]: Value[]) => {
  const number = toNumber(x);
  return { ...number, n: work(number.n) };
};
const PLAIN: Record<string, { from: number; to: number; work: (values: Value[]) => Value }> = {
  round: { from: 1, to: 2, work: atPlace((n) => Math.sign(n) * Math.round(Math.abs(n))) },
  floor: { from: 1, to: 2, work: atPlace(Math.floor) },
  ceil: { from: 1, to: 2, work: atPlace(Math.ceil) },
  abs: { from: 1, to: 1, work: one(Math.abs) },
  sqrt: {
    from: 1,
    to: 1,
    work: ([x]) => {
      const { n, grouped } = toNumber(x);
      if (n < 0) throw new Mistake("There is no root of a number below 0");
      return { n: Math.sqrt(n), places: 0, grouped };
    },
  },
  not: { from: 1, to: 1, work: ([x]) => !toYes(x) },
};
const OTHER_NAMES: Record<string, string> = { average: "avg", mean: "avg", total: "sum" };

/** For the list of suggestions. */
export const FUNCTIONS: { name: string; note: string }[] = [
  { name: "sum", note: "All numbers of a column together" },
  { name: "avg", note: "The average" },
  { name: "min", note: "The smallest" },
  { name: "max", note: "The largest" },
  { name: "count", note: "How many are filled in" },
  { name: "round", note: "Without decimals; round(x, 2) keeps two" },
  { name: "if", note: "if(Used > 100, \"High\", \"OK\")" },
  { name: "abs", note: "Without the minus" },
  { name: "floor", note: "Rounded down" },
  { name: "ceil", note: "Rounded up" },
  { name: "sqrt", note: "The square root" },
  { name: "and", note: "Yes when all are true" },
  { name: "or", note: "Yes when one is true" },
  { name: "not", note: "The opposite" },
];
const FUNCTION_NAMES = new Set([...FUNCTIONS.map((f) => f.name), ...Object.keys(OTHER_NAMES)]);

/** The names of the columns, in small letters; one that is there twice means the first. */
const namesOf = (table: Table) => table.rows[0].map(nameOf);

/** A column by its name, or a cell, at the start of a text. */
function placeAt(text: string, names: string[]): { length: number; token: { kind: "column"; column: number; isLetter?: boolean } | { kind: "cell"; row: number; column: number } | { kind: "unknown"; message: string } } | null {
  const inBrackets = /^\[([^\]]*)\]/.exec(text);
  if (inBrackets) {
    const column = names.indexOf(nameOf(inBrackets[1]));
    return { length: inBrackets[0].length, token: column >= 0 ? { kind: "column", column } : { kind: "unknown", message: `There is no column “${inBrackets[1].trim()}”` } };
  }
  const lower = text.toLowerCase();
  // The longest, so that "Total cost" is not "Total". Names with other signs need their brackets.
  const column = names.reduce((best, name, at) => {
    const fits = /^[\p{L}_][\p{L}\p{M}\p{N}_ ]*$/u.test(name) && lower.startsWith(name) && !/^[\p{L}\p{M}\p{N}_]/u.test(lower.slice(name.length));
    return fits && name.length > (names[best]?.length ?? 0) ? at : best;
  }, -1);
  if (column >= 0) return { length: names[column].length, token: { kind: "column", column } };
  const cell = /^([A-Za-z]{1,2})([1-9]\d{0,4})(?![\p{L}\p{M}\p{N}_])/u.exec(text);
  if (cell) return { length: cell[0].length, token: { kind: "cell", row: Number(cell[2]) - 1, column: columnOf(cell[1]) } };
  // "C" is the column with this letter above it.
  const letter = /^[A-Za-z]{1,2}(?![\p{L}\p{M}\p{N}_]|\s*\()/u.exec(text)?.[0];
  return letter && columnOf(letter) < names.length ? { length: letter.length, token: { kind: "column", column: columnOf(letter), isLetter: true } } : null;
}

/** What follows the name of a table that is not known: it must not be taken for something of the own table. */
const REST = /^(?:\[[^\]]*\]|[\p{L}_][\p{L}\p{M}\p{N}_ ]*)?(?:\s*:\s*[A-Za-z]{1,2}\d+)?/u;

function tokens(formula: string, { tables, at: own, path = "", notes }: Among): Token[] {
  const list: Token[] = [];
  const names = namesOf(tables[own]);
  let at = formula.indexOf("=") + 1;
  const add = (length: number, token: object) => {
    list.push({ from: at, to: at + length, ...token } as Token);
    at += length;
  };
  while (at < formula.length) {
    const rest = formula.slice(at);
    const space = /^\s+/.exec(rest)?.[0];
    if (space) {
      at += space.length;
      continue;
    }
    const text = /^(?:"([^"]*)"|“([^“”]*)”)/.exec(rest);
    if (text) {
      add(text[0].length, { kind: "text", value: text[1] ?? text[2] });
      continue;
    }
    const outer = NOTE_WORD.exec(rest);
    const other = TABLE_WORD.exec(rest.slice(outer?.[0].length ?? 0));
    if (other) {
      const noteName = outer && (outer[1] ?? outer[2]).trim();
      const note = noteName === null ? undefined : (notes?.find(noteName, path) ?? `There is no note “${noteName}”`);
      const prefix = (outer?.[0] ?? "") + other[0];
      const name = other[1] ?? other[2];
      if (typeof note === "string") {
        add(prefix.length + REST.exec(rest.slice(prefix.length))![0].length, { kind: "unknown", message: note });
        continue;
      }
      const all = note?.tables ?? tables;
      const table = findByName(all, name);
      const place = table >= 0 ? placeAt(rest.slice(prefix.length), namesOf(all[table])) : null;
      if (place) add(prefix.length + place.length, { ...place.token, note, table, prefix });
      else add(prefix.length, { kind: "unknown", message: table < 0 ? `There is no table “${name}” in ${note ? `“${noteName}”` : "this note"}` : `Which cell? Such as ${prefix}C5` });
      continue;
    }
    const digits = /^(?:\d+\.?\d*|\.\d+)(?![\p{L}_])/u.exec(rest)?.[0];
    if (digits) {
      add(digits.length, { kind: "number", value: { n: Number(digits), places: digits.split(".")[1]?.length ?? 0, grouped: false } });
      continue;
    }
    const word = /^[\p{L}_][\p{L}\p{M}\p{N}_]*/u.exec(rest)?.[0];
    const isCalled = !!word && /^\s*\(/.test(rest.slice(word.length));
    if (word && isCalled && FUNCTION_NAMES.has(word.toLowerCase())) {
      add(word.length, { kind: "function", name: OTHER_NAMES[word.toLowerCase()] ?? word.toLowerCase() });
      continue;
    }
    const place = placeAt(rest, names);
    if (place) {
      // The end of "Cards!C2:C4" is in the other table, too.
      const [start, colon] = list.slice(-2);
      const isEnd = place.token.kind === "cell" && colon?.kind === "sign" && colon.sign === ":" && start.kind === "cell";
      add(place.length, isEnd ? { ...place.token, note: start.note, table: start.table } : place.token);
      continue;
    }
    if (word) {
      if (/^(true|yes)$/i.test(word)) add(word.length, { kind: "text", value: "Yes" });
      else if (/^(false|no)$/i.test(word)) add(word.length, { kind: "text", value: "No" });
      else add(word.length, { kind: "unknown", message: isCalled ? `“${word}” is not something that can be worked out` : `There is no column “${word}”` });
      continue;
    }
    const sign = /^(?:<=|>=|<>|!=|==|[-+*/^%&=<>(),;:×÷−])/.exec(rest)?.[0];
    if (sign) add(sign.length, { kind: "sign", sign: { "×": "*", "÷": "/", "−": "-", ";": ",", "!=": "<>", "==": "=" }[sign] ?? sign });
    else if (rest.startsWith("#gone")) add(5, { kind: "unknown", message: "A cell that it used was deleted" });
    else add(1, { kind: "unknown", message: rest[0] === '"' ? "The second “\"” is missing" : `“${rest[0]}” does not belong here` });
  }
  return list;
}

/** A cell, with its note and the number of its table there. */
interface Spot {
  note: Note;
  table: number;
  row: number;
  column: number;
}

interface Parsed {
  work: Work;
  /** The columns it adds up: it is no part of their totals. */
  totals: Set<number>;
}

/** Turns a formula into what works it out. `cell` gives the value of another cell. */
function parse(formula: string, own: Spot, notes: Notes | undefined, columnCells: (note: Note, table: number, column: number) => Value[], cell: (spot: Spot) => Value): Parsed {
  if (formula.length > LONGEST) throw new Mistake("This is too long");
  const { tables, path } = own.note;
  const list = tokens(formula, { tables, at: own.table, path, notes });
  const totals = new Set<number>();
  let i = 0;
  const isSign = (...signs: string[]) => {
    const t = list[i];
    return t?.kind === "sign" && signs.includes(t.sign) ? t.sign : null;
  };
  const take = (...signs: string[]) => {
    const sign = isSign(...signs);
    if (sign) i++;
    return sign;
  };
  const close = () => {
    if (!take(")")) throw new Mistake(list[i] ? unexpected() : "A “)” is missing");
  };
  const unexpected = () => {
    const t = list[i];
    return t.kind === "unknown" ? t.message : `“${formula.slice(t.from, t.to)}” does not belong here`;
  };
  const isOwn = ({ note = own.note, table = own.table }: { note?: Note; table?: number }) => note.path === own.note.path && table === own.table;
  /** Where a cell is, when there is one. */
  const spotOf = ({ row, column, note = own.note, table = own.table }: { row: number; column: number; note?: Note; table?: number }): Spot => {
    const isThere = row < note.tables[table].rows.length && column < note.tables[table].align.length;
    if (!isThere) throw new Mistake(`There is no cell ${isOwn({ note, table }) ? "" : tableWord(note.tables, table)}${cellName(row, column)}`);
    return { note, table, row, column };
  };

  /** Two values with a sign between them, from the left. */
  const chain = (next: () => Work, signs: string[], work: (sign: string, a: Value, b: Value) => Value) => () => {
    let left = next();
    for (let sign = take(...signs); sign; sign = take(...signs)) {
      const [a, b, by] = [left, next(), sign];
      left = () => work(by, a(), b());
    }
    return left;
  };
  const comparison = (): Work =>
    chain(joined, ["=", "<>", "<", ">", "<=", ">="], (sign, a, b) => {
      const by = compare(a, b);
      return { "=": by === 0, "<>": by !== 0, "<": by < 0, ">": by > 0, "<=": by <= 0, ">=": by >= 0 }[sign]!;
    })();
  const joined = (): Work => chain(sum, ["&"], (_, a, b) => show(a) + show(b))();
  const sum = (): Work =>
    chain(product, ["+", "-"], (sign, x, y) => {
      const [a, b] = [toNumber(x), toNumber(y)];
      return combine(a, b, sign === "+" ? a.n + b.n : a.n - b.n, true);
    })();
  const product = (): Work =>
    chain(signed, ["*", "/"], (sign, x, y) => {
      const [a, b] = [toNumber(x), toNumber(y)];
      if (sign === "/" && !b.n) throw new Mistake("Dividing by 0 is not possible");
      return combine(a, b, sign === "*" ? a.n * b.n : a.n / b.n, false);
    })();
  const signed = (): Work => {
    const sign = take("-", "+");
    if (!sign) return power();
    const work = signed();
    return () => {
      const value = toNumber(work());
      return sign === "-" ? { ...value, n: -value.n } : value;
    };
  };
  const power = (): Work => {
    const base = part();
    if (!take("^")) return base;
    const by = signed();
    return () => {
      const [a, b] = [toNumber(base()), toNumber(by())];
      return combine(a, b, a.n ** b.n, false);
    };
  };
  const part = (): Work => {
    const work = single();
    if (!take("%")) return work;
    return () => simple(toNumber(work()).n / 100);
  };
  const single = (): Work => {
    const t = list[i];
    if (!t) throw new Mistake("Something is missing at the end");
    i++;
    switch (t.kind) {
      case "number":
      case "text":
        return () => t.value;
      case "column":
        if (!isOwn(t)) throw new Mistake(`${formula.slice(t.from, t.to)} is a whole column: use sum() around it, or one cell`);
        if (isSign(":")) throw new Mistake(`From … to … needs row numbers, such as sum(${cellName(own.row, t.column)}:${cellName(own.row, tables[own.table].align.length - 1)})`);
        return () => cell({ ...own, column: t.column });
      case "cell": {
        const spot = spotOf(t);
        if (isSign(":")) throw new Mistake("Cells from … to … need sum() or another function around them");
        return () => cell(spot);
      }
      case "function":
        i++;
        return call(t.name);
      case "sign":
        if (t.sign === "(") {
          const work = comparison();
          close();
          return work;
        }
    }
    i--;
    throw new Mistake(unexpected());
  };

  const call = (name: string): Work => {
    const isTotal = name in TOTALS || name === "count";
    const values: (() => Value[])[] = [];
    if (!isSign(")"))
      do values.push(isTotal ? cells() : listed(comparison()));
      while (take(","));
    close();
    const all = () => values.flatMap((v) => v());
    if (name === "count") return () => simple(all().filter((v) => v !== null && v !== "").length);
    // As in other spreadsheets, words in between do not count.
    if (isTotal) return () => TOTALS[name as keyof typeof TOTALS](all().flatMap((v) => (typeof v === "string" ? (readNumber(v) ?? []) : v === null || typeof v === "boolean" ? [] : v))) ?? "";
    if (name === "if") {
      if (values.length < 2 || values.length > 3) throw new Mistake("if needs a question, and what to show for yes and for no");
      // Only the one that is needed: the other may divide by 0.
      return () => (toYes(values[0]()[0]) ? values[1]()[0] : values[2] ? values[2]()[0] : "");
    }
    if (name === "and") return () => values.every((v) => toYes(v()[0]));
    if (name === "or") return () => values.some((v) => toYes(v()[0]));
    const known = PLAIN[name];
    if (values.length < known.from || values.length > known.to) throw new Mistake(`${name} needs ${known.from === known.to ? "one value" : "one or two values"}`);
    return () => known.work(all());
  };
  const listed = (work: Work) => () => [work()];
  /** What a total is made from: a whole column, the cells from one to another, or a value. */
  const cells = (): (() => Value[]) => {
    const [t, next, end] = list.slice(i, i + 3);
    const ends = (after: Token | undefined) => !after || (after.kind === "sign" && (after.sign === "," || after.sign === ")"));
    if (t?.kind === "column" && ends(next)) {
      i++;
      const { note = own.note, table = own.table } = t;
      if (isOwn(t)) totals.add(t.column);
      return () => columnCells(note, table, t.column);
    }
    if (t?.kind === "cell" && next?.kind === "sign" && next.sign === ":" && end?.kind === "cell" && t.table === end.table && t.note === end.note) {
      i += 3;
      const { note, table } = spotOf(t);
      spotOf(end);
      const [top, bottom] = [Math.min(t.row, end.row), Math.max(t.row, end.row)];
      const [left, right] = [Math.min(t.column, end.column), Math.max(t.column, end.column)];
      return () => Array.from({ length: (bottom - top + 1) * (right - left + 1) }, (_, k) => cell({ note, table, row: top + Math.floor(k / (right - left + 1)), column: left + (k % (right - left + 1)) }));
    }
    return listed(comparison());
  };

  const work = comparison();
  if (i < list.length) throw new Mistake(unexpected());
  return { work, totals };
}

// ---------- whole tables ----------

const keyOf = (row: number, column: number) => `${row},${column}`;

/** What the cells with a formula show, by "row,column". The head has none. */
export const calculate = (table: Table): Map<string, Result> => calculateAll([table])[0];

/** The same for all tables of a note, whose formulas can use each other's cells, and those of other notes. */
export function calculateAll(tables: Table[], { path = "", notes }: Around = {}): Map<string, Result>[] {
  const results = tables.map(() => new Map<string, Result>());
  const here: Note = { path, tables };
  const formulas = tables.flatMap(({ rows }, table) => rows.flatMap((r, row) => (row ? r.flatMap((text, column) => (isFormula(text) ? [{ note: here, table, row, column }] : [])) : [])));
  if (!formulas.length) return results;

  const found = new Map<string, Note | string>();
  const book: Notes | undefined = notes && {
    find: (name, from) => {
      const at = `${from}\n${name}`;
      if (!found.has(at)) {
        const note = notes.find(name, from);
        // This note as it is now, which may not be saved yet.
        found.set(at, typeof note !== "string" && note.path === path ? here : note);
      }
      return found.get(at)!;
    },
  };
  const nameOfSpot = ({ note, table, row, column }: Spot) => `${note.path}\n${table}!${keyOf(row, column)}`;
  const parsed = new Map<string, Parsed | Mistake | null>();
  const values = new Map<string, Value | Mistake>();
  const open = new Set<string>();
  /** Keeps a mistake for all who ask. A table that is too deep to work out is one, too. */
  const attempt = <T>(work: () => T): T | Mistake => {
    try {
      return work();
    } catch (error) {
      if (error instanceof Mistake) return error;
      if (error instanceof RangeError) return new Mistake("Too many cells need each other");
      throw error;
    }
  };

  /** The formula of a cell, or null. Only when it is asked for: of other notes, few are needed. */
  const formulaAt = (spot: Spot) => {
    const key = nameOfSpot(spot);
    if (!parsed.has(key)) {
      const text = spot.note.tables[spot.table].rows[spot.row][spot.column];
      parsed.set(key, spot.row && isFormula(text) ? attempt(() => parse(text, spot, book, columnCells(key), valueOf)) : null);
    }
    return parsed.get(key)!;
  };
  const valueOf = (spot: Spot): Value => {
    const key = nameOfSpot(spot);
    const formula = formulaAt(spot);
    if (!formula) {
      const text = plain(spot.note.tables[spot.table].rows[spot.row][spot.column]);
      return text ? (readNumber(text) ?? text) : null;
    }
    if (formula instanceof Mistake) throw formula;
    if (!values.has(key)) {
      if (open.has(key)) throw new Mistake("This cell needs its own result");
      open.add(key);
      values.set(key, attempt(formula.work));
      open.delete(key);
    }
    const value = values.get(key)!;
    if (value instanceof Mistake) throw value;
    return value;
  };
  const columnCells = (own: string) => (note: Note, table: number, column: number) =>
    note.tables[table].rows.flatMap((_, row) => {
      const spot = { note, table, row, column };
      if (!row || nameOfSpot(spot) === own) return [];
      const other = formulaAt(spot);
      return other && !(other instanceof Mistake) && other.totals.has(column) ? [] : [valueOf(spot)];
    });

  for (const spot of formulas) {
    // An empty cell is 0, as in Excel: with nothing to see, the formula would seem to be gone.
    const shown = attempt(() => show(valueOf(spot) ?? simple(0)));
    results[spot.table].set(keyOf(spot.row, spot.column), shown instanceof Mistake ? { text: shown.message, isError: true } : { text: shown, isError: false });
  }
  return results;
}

/** The table as it is shown, such as to sort by the results. */
export function shownRows({ tables, at, ...around }: Among): string[][] {
  const results = calculateAll(tables, around)[at];
  return tables[at].rows.map((r, row) => r.map((text, column) => results.get(keyOf(row, column))?.text ?? text));
}

// ---------- formulas that go along with a change ----------

/** Writes the formulas of a table again, with other texts for some of their parts. */
function rewriteParts(among: Among, change: (token: Token, all: Token[], at: number, own: { row: number; column: number }) => string | null): Table {
  const table = among.tables[among.at];
  const rows = table.rows.map((r, row) =>
    r.map((text, column) => {
      if (!row || !isFormula(text)) return text;
      const all = tokens(text, among);
      return all.reduceRight((now, token, at) => {
        const next = change(token, all, at, { row, column });
        return next === null ? now : now.slice(0, token.from) + next + now.slice(token.to);
      }, text);
    }),
  );
  return { ...table, rows };
}

/** Where a row or a column is after a change; null when it was deleted. */
export type Move = (at: number) => number | null;
const STAY: Move = (at) => at;

export interface Moves {
  row?: Move;
  column?: Move;
}

/** What a cell or a column in a formula is called after a change of its table; null when it stays as it is. */
function movedToken(token: Token, all: Token[], at: number, table: Table, { row = STAY, column = STAY }: Moves): string | null {
  const sizes = { row: table.rows.length, column: table.align.length };
  // The end of "B2:B4" that was deleted is the next cell that is still in between.
  const nearest = (move: Move, from: number, by: 1 | -1, size: number) => {
    for (let n = from; n >= 0 && n < size; n += by) if (move(n) !== null) return move(n);
    return null;
  };
  if (token.kind === "column" && token.isLetter) {
    const to = column(token.column);
    return to === null ? "#gone" : `${token.prefix ?? ""}${columnLetter(to)}`;
  }
  if (token.kind !== "cell" || token.row >= sizes.row || token.column >= sizes.column) return null;
  const isColon = (t?: Token) => t?.kind === "sign" && t.sign === ":";
  const by = isColon(all[at + 1]) ? 1 : isColon(all[at - 1]) ? -1 : 0;
  const to = by ? { row: nearest(row, token.row, by, sizes.row), column: nearest(column, token.column, by, sizes.column) } : { row: row(token.row), column: column(token.column) };
  return to.row === null || to.column === null ? "#gone" : `${token.prefix ?? ""}${cellName(to.row, to.column)}`;
}

/**
 * The same for a formula in another note, "=[Note1].[Cards]!B2".
 * @param around Finds the note as it was before the change.
 */
export function followInFormula(formula: string, around: Around, changed: { path: string; table: Table; at: number }, moves: Moves): string {
  // Its own table does not matter: only what is after the name of the note changes.
  const all = tokens(formula, { ...around, ...alone({ rows: [[]], align: [] }) });
  return all.reduceRight((now, token, at) => {
    if ((token.kind !== "cell" && token.kind !== "column") || token.note?.path !== changed.path || token.table !== changed.at) return now;
    const next = movedToken(token, all, at, changed.table, moves);
    return next === null ? now : now.slice(0, token.from) + next + now.slice(token.to);
  }, formula);
}

/** "B2" goes along when rows or columns are added, moved or deleted, in all tables of the note. Do this before the change. */
export function followCells({ tables, at: changed }: Among, moves: Moves): Table[] {
  return tables.map((_, own) =>
    rewriteParts({ tables, at: own }, (token, all, at) =>
      (token.kind === "cell" || token.kind === "column") && (token.table ?? own) === changed ? movedToken(token, all, at, tables[changed], moves) : null,
    ),
  );
}

/** How a column is called in a formula. Its letter, when its name is empty or another column has it. */
export function columnWord(table: Table, column: number, row: number): string {
  const names = namesOf(table);
  const name = plain(table.rows[0][column]);
  if (!name || names.indexOf(names[column]) !== column || /[[\]]/.test(name)) return cellName(row, column);
  return /^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u.test(name) && !FUNCTION_NAMES.has(name.toLowerCase()) && !/^(true|false|yes|no)$/i.test(name) ? name : `[${name}]`;
}

/** Formulas use the new name of a column, in all tables of the note. `before` is its old one. */
export function followName({ tables, at: changed }: Among, column: number, before: string): Table[] {
  const table = tables[changed];
  const old = { ...table, rows: [table.rows[0].map((text, i) => (i === column ? before : text)), ...table.rows.slice(1)] };
  const [was, is] = [namesOf(old), namesOf(table)];
  if (!was[column] || was.indexOf(was[column]) !== column || !is[column] || is.indexOf(is[column]) !== column) return tables;
  const all = withOwn({ tables, at: changed }, old);
  return tables.map((own, at) => {
    const next = rewriteParts({ tables: all, at }, (token) =>
      token.kind === "column" && !token.isLetter && token.column === column && (token.table ?? at) === changed ? `${token.prefix ?? ""}${columnWord(table, column, 0)}` : null,
    );
    return at === changed ? { ...next, rows: [own.rows[0], ...next.rows.slice(1)] } : next;
  });
}

/**
 * Formulas go on using the same tables after some were added, deleted, moved or named. `place` tells where each of the tables
 * before is now, or null when it was deleted.
 */
export function followTables(before: Table[], tables: Table[], place: (at: number) => number | null): Table[] {
  return tables.map((table, at) => {
    const own = before.findIndex((_, i) => place(i) === at);
    // A new one, whose formulas are about something else.
    if (own < 0) return table;
    return rewriteParts({ tables: withOwn({ tables: before, at: own }, table), at: own }, (token) => {
      if ((token.kind !== "cell" && token.kind !== "column") || !token.prefix || token.table === undefined) return null;
      const now = place(token.table);
      if (now === null) return "#gone";
      const isRight = findByName(tables, TABLE_WORD.exec(token.prefix)!.slice(1).find(Boolean)!) === now && tableWord(before, token.table) === tableWord(tables, now);
      if (isRight) return null;
      const cell = token.kind === "cell" ? cellName(token.row, token.column) : token.isLetter ? columnLetter(token.column) : columnWord(tables[now], token.column, 0);
      return `${tableWord(tables, now)}${cell}`;
    });
  });
}

/** Whether a formula adds up the column that it is in. */
const isTotal = (text: string, column: number, among: Among) =>
  isFormula(text) &&
  tokens(text, among).some((t, i, all) => t.kind === "column" && !t.prefix && t.column === column && all[i - 2]?.kind === "function" && all[i + 1]?.kind === "sign");
const TOTAL_NAME = /^(?:(?:grand |sub)?total|sum|الإجمالي|المجموع)$/i;
/** The rows with totals of what is above them, or that are called "Total". */
export function totalRows(table: Table): Set<number> {
  return new Set(table.rows.flatMap((r, row) => (row && (TOTAL_NAME.test(plain(r[0]).replace(/:$/, "")) || r.some((text, column) => isTotal(text, column, alone(table)))) ? [row] : [])));
}

/** Puts the formula of a cell into the other rows of its column. Only where nothing else is written, and not over a total. */
export function fillColumn(among: Among, row: number, column: number): Table {
  const { tables, at: own } = among;
  const table = tables[own];
  const formula = table.rows[row][column];
  const isFree = (text: string) => !text || (isFormula(text) && !isTotal(text, column, among));
  const filled = { ...table, rows: table.rows.map((r, at) => (at && isFree(r[column]) ? r.map((text, c) => (c === column ? formula : text)) : r)) };
  // "B2" in row 2 is "B3" in row 3. The total of another table stays the same for all.
  const stays = ({ note, table, row }: { note?: Note; table?: number; row: number }) => table !== undefined && (!!note || table !== own) && totalRows((note?.tables ?? tables)[table]).has(row);
  return rewriteParts({ ...among, tables: withOwn(among, filled) }, (token, _all, _at, cell) =>
    token.kind === "cell" && cell.column === column && filled.rows[cell.row][column] === formula && !stays(token)
      ? `${token.prefix ?? ""}${cellName(Math.max(0, token.row + cell.row - row), token.column)}`
      : null,
  );
}

/** A formula for another cell of its table, as in other spreadsheets: the cells it uses are as far away as before. */
export function moveFormula(among: Among, formula: string, by: { rows: number; columns: number }): string {
  if (!isFormula(formula)) return formula;
  return tokens(formula, among).reduceRight((now, token) => {
    if ((token.kind !== "cell" && !(token.kind === "column" && token.isLetter)) || token.prefix) return now;
    const column = token.column + by.columns;
    const row = token.kind === "cell" ? token.row + by.rows : 0;
    const next = column < 0 || row < 0 ? "#gone" : token.kind === "cell" ? cellName(row, column) : columnLetter(column);
    return now.slice(0, token.from) + next + now.slice(token.to);
  }, formula);
}

/** What is being written at the end of a formula, for suggestions: the word, and whether a value is expected there. */
export function writingAt(formula: string): { word: string; wantsValue: boolean } | null {
  if (!/^\s*=/.test(formula) || /^\s*=[=>]/.test(formula)) return null;
  const quotes = formula.match(/"/g)?.length ?? 0;
  if (quotes % 2) return null;
  const word = /(?:\[[^\]]*|[\p{L}_][\p{L}\p{M}\p{N}_ ]*)$/u.exec(formula)?.[0] ?? "";
  const before = formula.slice(0, formula.length - word.length).trimEnd();
  return { word, wantsValue: /[-+*/^&=<>(,;:!×÷−]$/.test(before) };
}
