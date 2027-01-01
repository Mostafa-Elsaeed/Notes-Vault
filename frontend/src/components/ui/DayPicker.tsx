"use client";

// The field for a day: a month to choose from.

import { CalendarDays } from "@/components/ui/appIcons";
import { useState } from "react";
import { dateOf, dayLabel, isoDay } from "@/lib/days";
import { MonthBar, MonthDays } from "./Month";
import { PopoverField } from "./PopoverField";
import styles from "./DayPicker.module.css";

interface DayPickerProps {
  value: string | null;
  onPick: (day: string | null) => void;
  canClear?: boolean;
}

export function DayPicker({ value, onPick, canClear }: DayPickerProps) {
  const [month, setMonth] = useState(() => (value ? dateOf(value) : new Date()));
  return (
    <div className={styles.picker}>
      <MonthBar shown={month} onShow={setMonth} onToday={() => onPick(isoDay(new Date()))} />
      <div className={styles.days}>
        <MonthDays shown={month}>
          {({ date, day, state }) => (
            <button type="button" className={state.replace(/is-(\w+)/g, (_, name: string) => styles[name])} aria-pressed={day === value} aria-label={date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })} onClick={() => onPick(day)}>
              {date.getDate()}
            </button>
          )}
        </MonthDays>
      </div>
      {canClear && value && (
        <button type="button" onClick={() => onPick(null)}>
          No day
        </button>
      )}
    </div>
  );
}

interface DayFieldProps {
  "aria-label": string;
  value: string | null;
  onChange: (day: string | null) => void;
  canClear?: boolean;
  placeholder?: string;
  className?: string;
}

export function DayField({ value, onChange, canClear, placeholder = "Set a day", ...field }: DayFieldProps) {
  return (
    <PopoverField {...field} icon={<CalendarDays size={15} />} shown={value && dayLabel(value)} placeholder={placeholder}>
      {(close) => (
        <DayPicker
          value={value}
          canClear={canClear}
          onPick={(day) => {
            close();
            if (day !== value) onChange(day);
          }}
        />
      )}
    </PopoverField>
  );
}
