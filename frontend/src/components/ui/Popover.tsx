"use client";

// A small window at a field, with anything in it. On a phone it comes up from the bottom. For lists, there is Popup.tsx.

import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useScreen } from "@/lib/screen";
import { styleOf, useLeave, usePlace } from "./usePlace";

interface PopoverProps {
  at: HTMLElement;
  title: string;
  /** @param isCancelled With Escape. */
  onClose: (isCancelled: boolean) => void;
  children: ReactNode;
}

const FIRST = "[data-first]";
const CAN_FOCUS = "button:not(:disabled), input:not(:disabled)";

export function Popover({ at, title, onClose, children }: PopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const isSheet = useScreen() === "phone";
  const place = usePlace(box, at, { isOff: isSheet });
  const leave = useCallback(() => onClose(false), [onClose]);
  useLeave(box, at, leave);

  const isShown = isSheet || !!place;
  useEffect(() => {
    if (!isShown) return;
    const el = box.current!;
    // On a phone, a text field would bring its keyboard.
    ((!isSheet && el.querySelector<HTMLElement>(FIRST)) || el).focus({ preventScroll: true });
    // Back to the field, unless something else was pressed.
    return () => {
      if (el.contains(document.activeElement) || document.activeElement === document.body) at.focus({ preventScroll: true });
    };
  }, [isShown, isSheet, at]);

  // A button that was pressed can go away with its line. The keys still have to work then.
  useEffect(() => {
    if (isShown && document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  });

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") return e.preventDefault(), onClose(true);
    if (e.key !== "Tab") return;
    const all = [...box.current!.querySelectorAll<HTMLElement>(CAN_FOCUS)];
    const [from, to] = e.shiftKey ? [all[0], all.at(-1)] : [all.at(-1), all[0]];
    if (document.activeElement !== from && !(e.shiftKey && document.activeElement === box.current)) return;
    e.preventDefault();
    to?.focus();
  };
  // For React, it is inside of what opened it, which must not notice what happens here.
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div className="popup-layer" onClick={stop} onPointerDown={stop} onMouseDown={stop} onFocus={stop} onBlur={stop} onKeyDown={onKeyDown}>
      {isSheet && <div className="popup-backdrop" />}
      <div ref={box} className={`menu popup is-panel${isSheet ? " is-sheet" : ""}${place?.up ? " is-up" : ""}`} style={isSheet ? undefined : styleOf(place)} role="dialog" aria-label={title} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
