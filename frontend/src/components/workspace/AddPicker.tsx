"use client";

// What one of the buttons under the field for something new offers. A choice is written into the field with its symbol.

import { type KeyboardEvent, type ReactNode, useState } from "react";
import { DayField } from "@/components/ui/DayPicker";
import { TimeField } from "@/components/ui/TimePicker";
import { showTime } from "@/lib/clock";
import { firstWeekday, longDay } from "@/lib/days";
import { understood, withSymbol } from "@/lib/tasks/expression";
import { tagsOf } from "@/lib/tasks/format";
import { lastWeeks, repeatOn } from "@/lib/tasks/habits";
import type { Quick } from "@/lib/tasks/quick";
import { repeatLabel, weekdaysOf } from "@/lib/tasks/repeat";
import { REPEATS, suggest } from "@/lib/tasks/suggest";
import { type AddPill, type PillKind, SYMBOL_OF } from "./addPills";
import { useWorkspace } from "./WorkspaceContext";

interface AddPickerProps {
  pill: AddPill;
  /** What is written so far. */
  quick: Quick;
  /** With what is not written, but goes without saying. */
  repeat: string | null;
  names: string[];
  tags: string[];
  onPut: (insert: string) => void;
  /** Null when there is nothing to take out. */
  onClear: (() => void) | null;
  onClose: () => void;
}

interface Choice {
  title: string;
  insert: string;
  isChosen: boolean;
}

/** The same ones as while it is typed, as if nothing of this kind was there yet. */
function choicesOf(kind: PillKind, { quick, repeat, names, tags }: Pick<AddPickerProps, "quick" | "repeat" | "names" | "tags">): Choice[] {
  if (kind === "repeat") return REPEATS.map((rule) => ({ title: repeatLabel(rule), insert: withSymbol("repeat", rule), isChosen: rule === repeat }));
  const others = { ...quick, marks: quick.marks.filter((m) => m.kind !== kind) };
  const values: Record<Exclude<PillKind, "tag">, string | null> = { day: quick.due, time: quick.time, remind: quick.remind, repeat, priority: quick.priority, list: quick.list };
  const written = kind === "tag" ? tagsOf(quick.title).map((t) => `#${t}`) : values[kind] ? [withSymbol(kind, values[kind])] : [];
  const shown = kind === "time" ? quick.time && showTime(quick.time) : values[kind as "list"];
  const only = kind === "day" || kind === "time" ? kind : undefined;
  return suggest({ symbol: SYMBOL_OF[kind], from: -1, query: "" }, { quick: others, lists: names, tags })
    .filter((s) => s.kind === kind || !only)
    .map(({ title, insert }) => ({ title, insert, isChosen: written.includes(insert) || title.toLowerCase() === shown?.toLowerCase() }));
}

const OWN: Partial<Record<PillKind, { label: string; placeholder: string }>> = {
  remind: { label: "Another reminder", placeholder: "45m, 1h30m, every 20m" },
  repeat: { label: "Another rule", placeholder: "2w, 3 days when done" },
};

export function AddPicker({ pill: { kind, name }, quick, repeat, names, tags, onPut, onClear, onClose }: AddPickerProps) {
  const { notice } = useWorkspace();
  const word = name.toLowerCase();
  const own = OWN[kind] ?? (kind === "list" || kind === "tag" ? { label: `New ${word}`, placeholder: `New ${word}` } : null);
  const more: Partial<Record<PillKind, ReactNode>> = {
    day: <DayField aria-label="Another day" placeholder="Another day" value={null} onChange={(day) => day && onPut(withSymbol("day", day))} />,
    time: <TimeField aria-label="Another time" placeholder="Another time" value={null} onChange={(time) => time && onPut(withSymbol("time", time))} />,
    repeat: <Weekdays repeat={repeat} onChange={(rule) => (rule ? onPut(withSymbol("repeat", rule)) : onClear?.())} />,
  };
  const write = (text: string) => {
    const insert = understood(kind, text);
    if (insert) onPut(insert);
    else notice(`"${text}" is not understood.`);
    return !!insert;
  };
  return (
    <div className="add-picker" role="group" aria-label={name} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
      {choicesOf(kind, { quick, repeat, names, tags }).map(({ title, insert, isChosen }) => (
        <button key={insert} type="button" className="choice" aria-pressed={isChosen} title={insert} onClick={() => onPut(insert)}>
          {title}
        </button>
      ))}
      {more[kind]}
      {own && <OwnChoice {...own} onWrite={write} />}
      {onClear && (
        <button type="button" className="choice is-clear" onClick={onClear}>
          Clear
        </button>
      )}
    </div>
  );
}

/** @param onWrite Whether it was understood. */
function OwnChoice({ label, placeholder, onWrite }: { label: string; placeholder: string; onWrite: (text: string) => boolean }) {
  const [text, setText] = useState("");
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    // It would add the task.
    e.preventDefault();
    if (text.trim() && onWrite(text)) setText("");
  };
  return <input type="text" dir="auto" className="choice" aria-label={label} placeholder={placeholder} title="Enter to add" autoComplete="off" enterKeyHint="done" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />;
}

function Weekdays({ repeat, onChange }: { repeat: string | null; onChange: (rule: string | null) => void }) {
  const chosen = repeat ? weekdaysOf(repeat) : [];
  return (
    <div className="weekdays" role="group" aria-label="On these days">
      {lastWeeks(1, firstWeekday(navigator.language)).map((date) => {
        const d = date.getDay();
        const isChosen = chosen.includes(d);
        return (
          <button key={d} type="button" aria-pressed={isChosen} aria-label={longDay(date)} title={longDay(date)} onClick={() => onChange(repeatOn(isChosen ? chosen.filter((x) => x !== d) : [...chosen, d]))}>
            {date.toLocaleDateString(undefined, { weekday: "narrow" })}
          </button>
        );
      })}
    </div>
  );
}
