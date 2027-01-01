"use client";

// Choosing a time: written, or with one press for the hour and one for the minutes. The browser's own field looks different everywhere.

import { Clock } from "@/components/ui/appIcons";
import { useState } from "react";
import { clockLabel, hasHalves, hourOf, isAfternoon, readClock, showTime } from "@/lib/clock";
import { pad } from "@/lib/days";
import { PopoverField } from "./PopoverField";
import styles from "./TimePicker.module.css";

const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const upTo = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const now = () => {
  const date = new Date();
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

interface TimePickerProps {
  value: string | null;
  onChange: (time: string | null) => void;
  /** With a button for it, or with Enter. */
  onDone: (time: string | null) => void;
  canClear?: boolean;
}

export function TimePicker({ value, onChange, onDone, canClear }: TimePickerProps) {
  const halves = hasHalves();
  /** While it is written, and then as it is shown everywhere. */
  const [typed, setTyped] = useState<string | null>(null);
  const [hour, minute] = value ? value.split(":").map(Number) : [null, null];
  const isLate = value ? isAfternoon(value) : new Date().getHours() >= 12;
  const choose = (h: number, m: number) => {
    setTyped(null);
    onChange(`${pad(h)}:${pad(m)}`);
  };
  const write = (text: string) => {
    setTyped(text);
    const time = readClock(text);
    if (time) onChange(time);
  };
  const cell = (n: number, label: string, isChosen: boolean, name: string, onClick: () => void) => (
    <button key={n} type="button" aria-pressed={isChosen} aria-label={name} onClick={onClick}>
      {label}
    </button>
  );
  const isWrong = !!typed?.trim() && !readClock(typed);
  return (
    <div className={styles.picker}>
      <div className={styles.head}>
        <input
          data-first
          type="text"
          aria-label="Time"
          aria-invalid={isWrong}
          placeholder={halves ? "7:30 PM" : "19:30"}
          autoComplete="off"
          enterKeyHint="done"
          value={typed ?? (value ? clockLabel(value, halves) : "")}
          onFocus={(e) => e.target.select()}
          onChange={(e) => write(e.target.value)}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => e.key === "Enter" && !isWrong && (e.preventDefault(), onDone(value))}
        />
        {halves && (
          <div className={styles.halves} role="group" aria-label="Half of the day">
            {["AM", "PM"].map((half, i) => (
              <button key={half} type="button" aria-pressed={isLate === !!i && value !== null} onClick={() => choose(hourOf(hour ?? 12, !!i), minute ?? 0)}>
                {half}
              </button>
            ))}
          </div>
        )}
      </div>
      <h3>Hour</h3>
      <div className={styles.cells} role="group" aria-label="Hour">
        {halves
          ? upTo(12, 1).map((h) => cell(h, String(h), hour !== null && (hour % 12 || 12) === h, `${h} ${isLate ? "PM" : "AM"}`, () => choose(hourOf(h, isLate), minute ?? 0)))
          : upTo(24).map((h) => cell(h, pad(h), hour === h, `${pad(h)}:00`, () => choose(h, minute ?? 0)))}
      </div>
      <h3>Minutes</h3>
      <div className={styles.cells} role="group" aria-label="Minutes">
        {MINUTES.map((m) => cell(m, `:${pad(m)}`, minute === m, `${m} minutes`, () => choose(hour ?? new Date().getHours(), m)))}
      </div>
      <footer>
        {canClear && value && (
          <button type="button" onClick={() => onDone(null)}>
            Clear
          </button>
        )}
        <button type="button" onClick={() => (setTyped(null), onChange(now()))}>
          Now
        </button>
        <button type="button" className="mod-cta" onClick={() => onDone(value)}>
          Done
        </button>
      </footer>
    </div>
  );
}

interface TimeFieldProps {
  "aria-label": string;
  value: string | null;
  /** Once, when it is closed, and not with each press. */
  onChange: (time: string | null) => void;
  /** It can also have no time. */
  canClear?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

/** The field for a time, wherever one is needed. */
export function TimeField({ value, onChange, canClear, placeholder = "Set a time", ...field }: TimeFieldProps) {
  const [chosen, setChosen] = useState(value);
  const save = (time: string | null) => time !== value && (time || canClear) && onChange(time);
  return (
    <PopoverField {...field} icon={<Clock size={15} />} shown={value && showTime(value)} placeholder={placeholder} onOpen={() => setChosen(value)} onLeave={() => save(chosen)}>
      {(close) => <TimePicker value={chosen} onChange={setChosen} canClear={canClear} onDone={(time) => (close(), save(time))} />}
    </PopoverField>
  );
}
