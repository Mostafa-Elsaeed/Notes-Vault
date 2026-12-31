// The text of a task while it is being understood. What was understood is taken out of it, and everything else stays at its place.

import { endWithComma, type Field } from "./fields";
import { TAG } from "./format";

export interface Mark {
  kind: "day" | "time" | "remind" | "repeat" | "priority" | "status" | "list" | "tag";
  from: number;
  to: number;
}

/** Marks of tasks in a note, such as "📅 2026-12-30", are not words. */
const NOT_WORDS = /https?:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+|(?:📅|🗓|⏰|🔔|✅|➕|🛫|⏳|⌛|❌)\uFE0F?\s*[\w:-]+/gu;

/** Also with its name, before a word: "@Date:tomorrow". */
const AT = /(?:^|\s)(@(?:(?:Date|Day|Time|Repeat):\s?)?)$/i;
/** "today :9pm" and "today: 9pm": the sign between a day and its time is no word. */
const JOINED = /(?:^|\s)(:\s?)$/;
const blank = (length: number) => " ".repeat(length);

export class TypedText {
  private readonly found: Mark[] = [];
  /** Addresses, also those of mail, are left alone. */
  private readonly addresses: string[] = [];
  private left: string;

  /** @param fields Those with their name: with it, it is clear what they are. */
  constructor(input: string, fields: Field[]) {
    this.left = input;
    for (const field of fields) this.cut(field.kind as Mark["kind"], field.from, endWithComma(input, field));
    this.left = this.left.replace(NOT_WORDS, (address) => (this.addresses.push(address), "\0".repeat(address.length)));
  }

  /** What is not understood yet, as long as the whole text. */
  get rest() {
    return this.left;
  }
  find(pattern: RegExp) {
    return pattern.exec(this.left);
  }
  /** Whether there is an "@" before it. */
  isMarked(m: RegExpExecArray) {
    return AT.test(this.left.slice(0, m.index));
  }
  take(kind: Mark["kind"], m: RegExpExecArray) {
    const start = m.index + /^\s*/.exec(m[0])![0].length;
    const before = this.left.slice(0, start);
    const sign = (AT.exec(before) ?? (kind === "time" ? JOINED.exec(before) : null))?.[1].length ?? 0;
    this.cut(kind, start - sign, m.index + m[0].length);
  }

  /** What was understood, in the order of the text. Tags are found, and stay in it. */
  get marks(): Mark[] {
    const tags = [...this.left.matchAll(TAG)].map((m): Mark => ({ kind: "tag", from: m.index + m[0].indexOf("#"), to: m.index + m[0].length }));
    return [...this.found, ...tags].sort((a, b) => a.from - b.from);
  }
  get title() {
    const addresses = [...this.addresses];
    return this.left.replace(/\0+/g, () => addresses.shift()!).replace(/\s+/g, " ").trim();
  }

  private cut(kind: Mark["kind"], from: number, to: number) {
    this.found.push({ kind, from, to });
    this.left = this.left.slice(0, from) + blank(to - from) + this.left.slice(to);
  }
}
