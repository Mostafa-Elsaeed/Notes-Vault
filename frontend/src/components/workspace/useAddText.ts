"use client";

// The text in the field for something new: what is typed, and what the suggestions and the buttons write into it.

import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import type { Quick } from "@/lib/tasks/quick";
import { suggest, type Suggestion, symbolAt } from "@/lib/tasks/suggest";
import type { Mark } from "@/lib/tasks/typedText";
import type { StatusLook } from "@/lib/tasks/statuses";
import { type PillKind, SYMBOL_OF } from "./addPills";

interface Options {
  field: HTMLInputElement | null;
  start: string;
  read: (text: string, skipDate: boolean) => Quick;
  names: string[];
  tags: string[];
  statuses: StatusLook[];
}

/** With a finger, the field only gets the focus when it is touched: the keyboard would hide the buttons. */
const hasMouse = () => window.matchMedia("(pointer: fine)").matches;

export function useAddText({ field, start, read, names, tags, statuses }: Options) {
  const [text, setText] = useState(start);
  const [cursor, setCursor] = useState(start.length);
  /** The suggestions are only there while something is typed, and not when the field is entered again. */
  const [isTyping, setTyping] = useState(false);
  const [skipDate, setSkipDate] = useState(false);
  /** The button for a day or a time was used for the "@" at this place. */
  const [asked, setAsked] = useState<{ from: number; only?: "day" | "time" } | null>(null);
  /** Where the cursor has to be once the field has its new text. */
  const [next, setNext] = useState<{ at: number } | null>(null);

  const quick = read(text, skipDate);
  const typed = useMemo(() => (isTyping ? symbolAt(text, cursor) : null), [isTyping, text, cursor]);
  const found: Suggestion[] = typed ? suggest(typed, { quick, lists: names, tags, statuses, only: asked?.from === typed.from ? asked.only : undefined }) : [];
  const stopTyping = useCallback(() => setTyping(false), []);

  useLayoutEffect(() => {
    if (!next) return;
    field?.focus();
    field?.setSelectionRange(next.at, next.at);
  }, [next, field]);

  const write = (now: string, to: number, typing: boolean, focus = true) => {
    if (focus) setNext({ at: to });
    setText(now);
    setCursor(to);
    setTyping(typing);
  };
  const type = (now: string, to: number) => {
    setText(now);
    setCursor(to);
    setTyping(true);
    if (!now) setSkipDate(false);
  };
  const clear = () => {
    setText("");
    setCursor(0);
    setSkipDate(false);
  };
  /** Takes the place of the symbol that is typed. */
  const pick = (i: number) => {
    if (!typed) return;
    const before = text.slice(0, typed.from) + found[i].insert;
    write(`${before} ${text.slice(cursor).trimStart()}`, before.length + 1, false);
  };
  const putSymbol = (kind: PillKind) => {
    const before = text.slice(0, cursor);
    const now = before + (before && !/\s$/.test(before) ? " " : "") + SYMBOL_OF[kind];
    const after = text.slice(cursor);
    setAsked({ from: now.length - 1, only: kind === "day" || kind === "time" ? kind : undefined });
    write(now + (after && !/^\s/.test(after) ? " " : "") + after, now.length, true);
  };
  const without = (marks: Mark[]) => marks.reduceRight((t, m) => t.slice(0, m.from) + t.slice(m.to), text).replace(/\s+/g, " ").trim();
  const marksOf = (kinds: Mark["kind"][]) => quick.marks.filter((m) => kinds.includes(m.kind));

  /** Takes the words of these kinds out of the text. */
  const remove = (...kinds: Mark["kind"][]) => {
    const marks = marksOf(kinds);
    // A word that only looks like a day belongs to the text.
    if (kinds.includes("day") && !marks.some((m) => text[m.from] === "@")) return setSkipDate(true);
    const now = without(marks);
    write(now, now.length, false, hasMouse());
  };
  /** Writes it at the end, instead of what was there of this kind. There can be more than one tag: the same one is taken out again. */
  const put = (kind: PillKind, insert: string) => {
    const marks = marksOf([kind]).filter((m) => kind !== "tag" || text.slice(m.from, m.to) === insert);
    const rest = without(marks);
    const now = kind === "tag" && marks.length ? rest : `${rest} ${insert} `.trimStart();
    if (kind === "day") setSkipDate(false);
    write(now, now.length, false, hasMouse());
  };

  return { text, setText, setCursor, quick, typed, found, stopTyping, type, clear, pick, putSymbol, put, remove };
}
export type AddText = ReturnType<typeof useAddText>;
