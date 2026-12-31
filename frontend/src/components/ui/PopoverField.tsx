"use client";

// A field whose value is chosen in a small window: a time or a day.

import { type ReactNode, useState } from "react";
import { Popover } from "./Popover";

interface PopoverFieldProps {
  "aria-label": string;
  icon: ReactNode;
  /** What is chosen, or null for nothing. */
  shown: string | null;
  placeholder: string;
  disabled?: boolean;
  className?: string;
  /** @param close With what has to happen then: see onLeave of a picker. */
  children: (close: () => void) => ReactNode;
  /** It is closed with a press beside it: what was chosen so far counts. */
  onLeave?: () => void;
  onOpen?: () => void;
}

export function PopoverField({ icon, shown, placeholder, disabled, className = "", children, onLeave, onOpen, "aria-label": label }: PopoverFieldProps) {
  const [field, setField] = useState<HTMLButtonElement | null>(null);
  const [isOpen, setOpen] = useState(false);
  const close = () => setOpen(false);
  const open = () => {
    onOpen?.();
    setOpen(true);
  };
  const leave = (isCancelled: boolean) => {
    close();
    if (!isCancelled) onLeave?.();
  };
  return (
    <>
      <button ref={setField} type="button" className={`dropdown ${className}`} aria-label={`${label}: ${shown ?? "none"}`} aria-haspopup="dialog" aria-expanded={isOpen} disabled={disabled} onClick={() => (isOpen ? leave(false) : open())}>
        {icon}
        <span className={`dropdown-value${shown ? "" : " is-empty"}`}>{shown ?? placeholder}</span>
      </button>
      {isOpen && field && !disabled && (
        <Popover at={field} title={label} onClose={leave}>
          {children(close)}
        </Popover>
      )}
    </>
  );
}
