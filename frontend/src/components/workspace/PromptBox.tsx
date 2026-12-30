"use client";

// The window of the quick switcher and the command prompt: a field, and below it what can be done with what is typed.

import { ChevronLeft, ChevronRight, CornerDownLeft } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Quick } from "@/lib/tasks/quick";
import { Coloured } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

export interface Suggestion {
  id: string;
  title: string;
  note?: ReactNode;
  icon?: ReactNode;
  /** The keys of a command. */
  keys?: string;
  /** Shown above the first one of a group. */
  group?: string;
  /** With Ctrl. For what is added, it means that another one follows. False: it could not be done, and the text stays. Without it, Enter goes to `step`. */
  run?: (withCtrl: boolean) => void | Promise<unknown>;
  /** What can be done with it. */
  step?: Step;
  /** Only completes what is typed. */
  complete?: string;
  isAdding?: boolean;
  /** With Ctrl, the window stays open for something else. */
  stays?: boolean;
  /** Goes back instead. */
  isBack?: boolean;
}

/** One thing that was chosen, with its own list. */
export interface Step {
  title: string;
  placeholder: string;
  /** What is written changes this task or habit. */
  writes?: "task" | "habit";
  /** What always goes with the text, such as what it would change, and what is chosen by its name. */
  items: (text: string, quick: Quick) => { first?: Suggestion[]; named: Suggestion[]; last?: Suggestion[] };
}

export interface PromptProps {
  onClose: () => void;
}

interface PromptBoxProps extends PromptProps {
  query: string;
  onQuery: (text: string, cursor: number) => void;
  onCursor?: (cursor: number) => void;
  placeholder: string;
  items: Suggestion[];
  /** The one that Enter takes at first. */
  start?: number;
  marks?: Quick["marks"];
  /** Puts it into the text, and says where the cursor is then. */
  onComplete?: (insert: string) => number;
  verb: string;
  /** What was chosen, before the field. */
  within?: string;
  onStep?: (step: Step) => void;
  onBack?: () => void;
  /** After something was done with Ctrl. */
  onDone?: (s: Suggestion) => void;
  ctrl?: string;
}

export function PromptBox({ query, onQuery, onCursor, placeholder, items, start = 0, marks, onComplete, verb, within, onStep, onBack, onDone, ctrl, onClose }: PromptBoxProps) {
  const ws = useWorkspace();
  /** Chosen with the arrows or the mouse; what is typed next begins at the start again. */
  const [moved, setMoved] = useState<number | null>(null);
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const selected = Math.min(moved ?? start, items.length - 1);

  useEffect(() => {
    // With the heading above it.
    const el = list.current?.querySelector(".is-selected");
    if (selected === 0) list.current?.scrollTo({ top: 0 });
    else el?.scrollIntoView({ block: "nearest" });
  }, [selected, query]);

  const goTo = (step: Step) => {
    setMoved(null);
    onStep?.(step);
    field?.focus();
  };
  const goBack = () => {
    setMoved(null);
    onBack?.();
    field?.focus();
  };
  const choose = async (s: Suggestion | undefined, withCtrl: boolean) => {
    if (!s || busy.current) return;
    if (s.isBack) return goBack();
    if (!s.run && s.step) return goTo(s.step);
    if (s.complete !== undefined) {
      const to = onComplete!(s.complete);
      setMoved(null);
      // Once React has written the new text into it.
      return void requestAnimationFrame(() => (field?.focus(), field?.setSelectionRange(to, to)));
    }
    if (!s.isAdding && !(withCtrl && s.stays)) {
      onClose();
      try {
        await s.run?.(withCtrl);
      } catch (error) {
        ws.notice((error as Error).message);
      }
      return;
    }
    // It stays open until it is saved, so that nothing that was written is lost.
    busy.current = true;
    try {
      if ((await s.run?.(withCtrl)) === false) return;
      if (!withCtrl) return onClose();
      onDone?.(s);
      // A command such as "larger" can be given again.
      if (s.isAdding) setMoved(null);
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      busy.current = false;
    }
  };
  const step = items[selected]?.step;
  const completion = items[selected]?.complete !== undefined ? items[selected] : items.find((i) => i.complete !== undefined);

  return (
    <div className="modal-container">
      <div className="modal-bg" onMouseDown={onClose} />
      <div className="prompt">
        <div className="prompt-input-container">
          {within && (
            <button className="prompt-within" aria-label={`Back from ${within}`} onMouseDown={(e) => e.preventDefault()} onClick={goBack}>
              <ChevronLeft size={14} />
              <span dir="auto">{within}</span>
            </button>
          )}
          <div className="task-add-field">
            <Coloured text={query} marks={marks ?? []} at={null} setAt={() => {}} field={field} />
            <input
              ref={setField}
              className="prompt-input"
              autoFocus
              dir="auto"
              autoComplete="off"
              value={query}
              placeholder={placeholder}
              aria-label={placeholder}
              onChange={(e) => {
                onQuery(e.target.value, e.target.selectionStart ?? e.target.value.length);
                setMoved(null);
              }}
              onSelect={(e) => onCursor?.(e.currentTarget.selectionStart ?? 0)}
              onKeyDown={(e) => {
                // A word that is still being put together, such as in Japanese.
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
                  e.preventDefault();
                  setMoved(Math.min(selected + 1, items.length - 1));
                } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
                  e.preventDefault();
                  setMoved(Math.max(selected - 1, 0));
                } else if (e.key === "Tab") {
                  e.preventDefault();
                  if (e.shiftKey) goBack();
                  else if (completion) void choose(completion, false);
                  else if (step) goTo(step);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  void choose(items[selected], e.ctrlKey || e.metaKey);
                } else if (within && (e.key === "Escape" || (e.key === "Backspace" && !query))) {
                  e.preventDefault();
                  e.stopPropagation();
                  goBack();
                } else if (e.key === "Escape") {
                  onClose();
                }
              }}
            />
          </div>
        </div>
        <div className="prompt-results" ref={list}>
          {items.length === 0 && <div className="suggestion-empty">No matches.</div>}
          {items.map((s, i) => (
            <div key={s.id}>
              {s.group && s.group !== items[i - 1]?.group && <div className="prompt-group">{s.group}</div>}
              <div
                className={`suggestion-item${i === selected ? " is-selected" : ""}`}
                onMouseMove={() => i !== selected && setMoved(i)}
                // The field keeps the focus, and with it the keyboard on the screen.
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => void choose(s, e.ctrlKey || e.metaKey)}
              >
                {s.icon && <span className="suggestion-icon">{s.icon}</span>}
                <div className="suggestion-content">
                  <div className="suggestion-title" dir="auto">
                    {s.title}
                  </div>
                  {s.note && <div className="suggestion-note">{s.note}</div>}
                </div>
                {s.keys && <kbd className="suggestion-hotkey">{s.keys}</kbd>}
                {s.step && (
                  <button
                    className="clickable-icon suggestion-step"
                    tabIndex={-1}
                    aria-label={`What to do with ${s.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      goTo(s.step!);
                    }}
                  >
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="prompt-instructions">
          <span>
            <kbd>↑↓</kbd> to navigate
          </span>
          <span>
            <kbd>
              <CornerDownLeft size={10} />
            </kbd>{" "}
            to {items[selected]?.complete !== undefined ? "complete" : items[selected]?.step && !items[selected].run ? "choose" : verb}
          </span>
          {completion && (
            <span>
              <kbd>tab</kbd> to complete
            </span>
          )}
          {!completion && step && items[selected].run && (
            <span>
              <kbd>tab</kbd> for more
            </span>
          )}
          {ctrl && (
            <span>
              <kbd>ctrl ↵</kbd> {ctrl}
            </span>
          )}
          <span>
            <kbd>esc</kbd> to {within ? "go back" : "dismiss"}
          </span>
        </div>
      </div>
    </div>
  );
}
