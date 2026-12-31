// A task in one line of symbols, "Call Omar @30/01/2027 @7:00pm ^10m *monthly !high ~Home #work": what the entry field understood,
// and how each choice of its buttons is written. parseQuick reads it again.

import { writeClock } from "@/lib/clock";
import { againOf, understandEarly } from "./early";
import { writeDay, writeName } from "./fields";
import { stripTags, tagsOf } from "./format";
import { INBOX, listName } from "./lists";
import type { Quick } from "./quick";
import { readShort, writeShort } from "./repeat";
import type { Mark } from "./typedText";

type Kind = Mark["kind"];
export interface Piece {
  /** None for the words. */
  kind?: Kind;
  text: string;
}

/** "Health and fitness" is #Health-and-fitness. */
const asTag = (words: string) => words.trim().replace(/^#/, "").replace(/[^\p{L}\p{N}_/-]+/gu, "-").replace(/^-+|-+$/g, "");

/** A value as the app keeps it, with its symbol. */
const WRITE: Record<Kind, (value: string) => string> = {
  day: (day) => `@${writeDay(day)}`,
  time: (time) => `@${writeClock(time)}`,
  remind: (early) => (againOf(early) ? `^every:${againOf(early)}` : `^${early}`),
  repeat: writeShort,
  priority: (priority) => `!${priority}`,
  status: (status) => `%${writeName(status)}`,
  list: (list) => `~${writeName(list)}`,
  tag: (tag) => `#${tag}`,
};
export const withSymbol = (kind: Kind, value: string) => WRITE[kind](value);

/** What someone wrote for one of the buttons, such as "45m" for a reminder. Null when it is not understood. */
export function understood(kind: Kind, text: string): string | null {
  const read: Partial<Record<Kind, (text: string) => string | null>> = {
    remind: understandEarly,
    repeat: (words) => readShort(words.replace(/^\*/, "")),
    list: (name) => name.replace(/["~]/g, "").trim(),
    tag: asTag,
  };
  const value = read[kind]?.(text);
  return value ? withSymbol(kind, value) : null;
}

export function expressionOf({ title, due, time, remind, repeat, priority, status, list }: Omit<Quick, "marks">): Piece[] {
  const words = stripTags(title);
  const values: [Kind, string | null][] = [
    ["day", due],
    ["time", time],
    ["remind", remind],
    ["repeat", repeat],
    ["priority", priority],
    ["status", status === "todo" ? null : status],
    ["list", list && listName(list) !== INBOX ? listName(list) : null],
    ...tagsOf(title).map((tag): [Kind, string] => ["tag", tag]),
  ];
  return [...(words ? [{ text: words }] : []), ...values.flatMap(([kind, value]) => (value ? [{ kind, text: withSymbol(kind, value) }] : []))];
}
