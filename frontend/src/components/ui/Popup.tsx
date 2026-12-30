"use client";

// Every list that pops up looks and works like this one: menus, select boxes and suggestions under a text field.

import { Check } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { findTyped, moveTo, type Place, placeAt, placeBy } from "@/lib/popup";
import { useScreen } from "@/lib/screen";

export interface PopupItem {
  title?: string;
  /** A second, quieter line. */
  note?: string;
  icon?: ReactNode;
  /** At the end of the line, such as a number. */
  hint?: ReactNode;
  danger?: boolean;
  separator?: boolean;
}

/** Letters that are typed quickly after each other are one word. */
const WORD_MS = 700;

interface Props {
  items: PopupItem[];
  /** A point, or the field it belongs to. */
  at: { x: number; y: number } | HTMLElement;
  /** What it starts at, when that is not the left edge of the field. */
  near?: HTMLElement | null;
  /** The first line can be taken at once with Enter or Tab. */
  first?: boolean;
  /** "suggest" leaves the keyboard to the text field, apart from ↑, ↓, Enter and Escape. */
  kind: "menu" | "select" | "suggest";
  /** What it is about. On a phone, where it is far from what was touched. */
  title?: string;
  /** The line that is chosen now. */
  selected?: number;
  id?: string;
  onPick: (index: number) => void;
  onClose: () => void;
}

/** Below the field, but starting where the other one is. */
function boxOf(field: HTMLElement, near?: HTMLElement | null) {
  const { left, top, bottom, width } = field.getBoundingClientRect();
  return near ? { left: near.getBoundingClientRect().left, top, bottom, width: 0 } : { left, top, bottom, width };
}

/** As large as it wants to be, and not as it was made the last time. */
function sizeOf(el: HTMLElement) {
  const { left, width, maxWidth } = el.style;
  Object.assign(el.style, { left: "0", width: "", maxWidth: "" });
  // The browser rounds the width: without one more, the longest line could wrap.
  const size = { width: el.offsetWidth + 1, height: el.scrollHeight + el.offsetHeight - el.clientHeight };
  Object.assign(el.style, { left, width, maxWidth });
  return size;
}

export function Popup({ items, at, near, first, kind, title, selected = -1, id, onPick, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [active, setActive] = useState(first ? 0 : selected);
  const [lines, setLines] = useState(items);
  if (first && lines !== items) {
    setLines(items);
    setActive(0);
  }
  const typed = useRef({ word: "", at: 0 });
  const sheet = useScreen() === "phone" && kind !== "suggest";
  const field = at instanceof HTMLElement ? at : null;
  const { x, y } = at instanceof HTMLElement ? { x: 0, y: 0 } : at;

  useLayoutEffect(() => {
    if (sheet) return;
    const update = () => {
      const el = box.current;
      if (!el) return;
      // The keyboard on the screen takes its part away.
      const view = { width: window.innerWidth, height: Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity) };
      const size = sizeOf(el);
      setPlace(field ? placeBy(boxOf(field, near), size, view) : placeAt({ x, y }, size, view));
    };
    update();
    const onScroll = (e: Event) => field && !box.current?.contains(e.target as Node) && update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("scroll", onScroll, { capture: true });
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [sheet, field, near, x, y, items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const names = items.map((item) => (item.separator ? undefined : item.title));
      const handled = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "Escape") return handled(), onClose();
      if (e.key === "Tab" && !(first && !e.shiftKey && names[active] !== undefined)) return onClose();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" || e.key === "Tab" || (e.key === " " && kind !== "suggest")) {
        if (names[active] === undefined) return kind === "suggest" ? onClose() : handled();
        handled();
        return onPick(active);
      }
      const next = kind === "suggest" && !e.key.startsWith("Arrow") ? null : moveTo(e.key, active, names);
      if (next !== null) return handled(), setActive(next);
      if (kind === "suggest" || e.key.length !== 1) return;
      handled();
      const now = Date.now();
      typed.current = { word: now - typed.current.at < WORD_MS ? typed.current.word + e.key : e.key, at: now };
      const found = findTyped(typed.current.word, active, names);
      if (found !== null) setActive(found);
    };
    const onPress = (e: Event) => {
      const target = e.target as Element;
      if (box.current?.contains(target) || field?.contains(target)) return;
      // The first press beside it only closes the list, and not the window behind it as well.
      if (target.closest(".modal-bg, .popup-backdrop")) e.stopPropagation();
      onClose();
    };
    const onBlur = (e: Event) => e.target === window && onClose();
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("mousedown", onPress, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("mousedown", onPress, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [items, active, kind, first, field, onPick, onClose]);

  useEffect(() => {
    list.current?.querySelector(".menu-item.is-active")?.scrollIntoView({ block: "nearest" });
    // The focus stays in the field, so a screen reader has to be told.
    if (!field || !id) return;
    if (active >= 0) field.setAttribute("aria-activedescendant", `${id}-${active}`);
    return () => field.removeAttribute("aria-activedescendant");
  }, [active, field, id, sheet]);

  const icons = items.some((item) => item.icon);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    // For React, it is inside of what opened it, which must not notice what happens here.
    <div className="popup-layer" onClick={stop} onPointerDown={stop} onContextMenu={(e) => (stop(e), e.preventDefault())} onMouseDown={(e) => (stop(e), e.preventDefault())}>
      {sheet && <div className="popup-backdrop" />}
      <div
        ref={box}
        className={`menu popup is-${kind}${sheet ? " is-sheet" : ""}${place?.up ? " is-up" : ""}`}
        style={sheet ? undefined : place ? { left: place.left, top: place.top, width: place.width, maxWidth: place.width, maxHeight: place.maxHeight } : { left: 0, top: 0, visibility: "hidden" }}
      >
        {sheet && title && <div className="popup-title" dir="auto">{title}</div>}
        <div ref={list} id={id} role={kind === "menu" ? "menu" : "listbox"} aria-label={title}>
          {items.map((item, i) =>
            item.separator ? (
              <div key={i} className="menu-separator" role="separator" />
            ) : (
              <div
                key={i}
                id={id && `${id}-${i}`}
                role={kind === "menu" ? "menuitem" : "option"}
                aria-selected={kind === "menu" ? undefined : i === selected}
                className={`menu-item${item.danger ? " is-warning" : ""}${i === active ? " is-active" : ""}${i === selected ? " is-chosen" : ""}`}
                onPointerMove={(e) => e.pointerType === "mouse" && i !== active && setActive(i)}
                onClick={() => onPick(i)}
              >
                {icons && <span className="menu-item-icon">{item.icon}</span>}
                <span className="menu-item-title" dir="auto">
                  {item.title}
                  {item.note && <small>{item.note}</small>}
                </span>
                {item.hint !== undefined && <span className="menu-item-hint">{item.hint}</span>}
                {i === selected && <Check className="menu-item-check" size={16} />}
              </div>
            ),
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
