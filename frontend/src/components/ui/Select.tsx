"use client";

// Fields to choose from a list. The browser's own ones look different everywhere, and cannot be given the colours of the app.

import { ChevronDown } from "@/components/ui/appIcons";
import { type InputHTMLAttributes, type ReactNode, useCallback, useId, useMemo, useRef, useState } from "react";
import { Popup } from "./Popup";

export interface Option<T extends string | number> {
  value: T;
  label: string;
  note?: string;
  icon?: ReactNode;
  /** At the end of its line in the list. */
  hint?: ReactNode;
}

interface SelectProps<T extends string | number> {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  "aria-label"?: string;
  /** In front of the value, as in "Sort by: Name". */
  prefix?: string;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function Select<T extends string | number>({ value, options, onChange, prefix, className = "", disabled, autoFocus, "aria-label": label }: SelectProps<T>) {
  const id = useId();
  const [field, setField] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const selected = options.findIndex((o) => o.value === value);
  const shown = options[Math.max(selected, 0)] as Option<T> | undefined;
  const items = useMemo(() => options.map(({ label: title, note, icon, hint }) => ({ title, note, icon, hint })), [options]);
  const close = useCallback(() => setOpen(false), []);
  const pick = (i: number) => {
    setOpen(false);
    if (options[i].value !== value) onChange(options[i].value);
  };
  return (
    <>
      <button
        ref={setField}
        type="button"
        role="combobox"
        className={`dropdown ${className}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (open || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey) return;
          e.preventDefault();
          setOpen(true);
        }}
        // The space bar presses a button when it comes up, also after it has chosen something in the list.
        onKeyUp={(e) => e.key === " " && open && e.preventDefault()}
      >
        {shown?.icon}
        <span className="dropdown-value" dir="auto">
          {prefix && `${prefix}: `}
          {shown?.label}
        </span>
        <ChevronDown className="dropdown-arrow" size={14} aria-hidden="true" />
      </button>
      {open && field && !disabled && <Popup id={id} kind="select" at={field} items={items} selected={selected} title={label ?? prefix} onPick={pick} onClose={close} />}
    </>
  );
}

const MOST = 100;

/** A text field with suggestions. Anything else can be typed too. */
export function SuggestInput({ suggestions, onInput, onClick, onKeyDown, onBlur, ...props }: InputHTMLAttributes<HTMLInputElement> & { suggestions: string[] }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [field, setField] = useState<HTMLInputElement | null>(null);
  /** What is typed, to look for; "" shows all, null none. */
  const [query, setQuery] = useState<string | null>(null);
  const items = useMemo(() => {
    const words = query?.toLowerCase().trim();
    const found = words === undefined ? [] : suggestions.filter((s) => s.toLowerCase().includes(words));
    return found.slice(0, MOST).map((title) => ({ title }));
  }, [suggestions, query]);
  const close = useCallback(() => setQuery(null), []);
  const pick = (i: number) => {
    const el = input.current!;
    // As if it had been typed: that works with and without a state of its own.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, items[i].title);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    setQuery(null);
  };
  return (
    <>
      <input
        {...props}
        ref={(el) => {
          input.current = el;
          setField(el);
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={items.length > 0}
        aria-controls={items.length > 0 ? id : undefined}
        autoComplete="off"
        onInput={(e) => (setQuery(e.currentTarget.value), onInput?.(e))}
        onClick={(e) => (setQuery((q) => q ?? ""), onClick?.(e))}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || query !== null) return onKeyDown?.(e);
          e.preventDefault();
          setQuery("");
        }}
        onBlur={(e) => (close(), onBlur?.(e))}
      />
      {items.length > 0 && field && <Popup id={id} kind="suggest" at={field} items={items} onPick={pick} onClose={close} />}
    </>
  );
}
