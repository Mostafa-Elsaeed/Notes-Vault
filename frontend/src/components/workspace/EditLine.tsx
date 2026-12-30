"use client";

// Something whose name is changed right in its place, such as a list or a status. It is saved with Enter, or when something else is clicked.

import { Check } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Colour, COLOURS } from "@/lib/tasks/colours";
import { Dot } from "./Dot";

interface EditLineProps {
  label: string;
  /** What it is, such as "list". */
  of: string;
  name: string;
  /** It always has the same name, and only its look can change. */
  fixed?: boolean;
  onName: (name: string) => void;
  /** The button that shows what else can be chosen. */
  look: { name: string; title: string; mark: ReactNode };
  startsOpen: boolean;
  children: ReactNode;
  /** @returns What is wrong. An error is shown, too. */
  onSave: () => Promise<string | null>;
  onClose: () => void;
}

export function EditLine({ label, of, name, fixed, onName, look, startsOpen, children, onSave, onClose }: EditLineProps) {
  const [isOpen, setOpen] = useState(startsOpen);
  const [problem, setProblem] = useState("");
  /** Leaving the field and Enter can come together. */
  const isOver = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  // It can be wider than what was there before.
  useEffect(() => {
    // Not returned: newer browsers give a promise, which React would take for its cleanup.
    form.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  const close = () => {
    isOver.current = true;
    onClose();
  };
  const save = async () => {
    if (isOver.current) return;
    isOver.current = true;
    const wrong = await onSave().catch((error: Error) => error.message);
    if (!wrong) return onClose();
    isOver.current = false;
    setProblem(wrong);
  };
  return (
    <form
      ref={form}
      className="task-list-edit"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      // The field keeps the focus while something is chosen, so that leaving it means that all is done.
      onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && void save()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <div>
        <button type="button" aria-label={look.name} title={look.title} aria-expanded={isOpen} onClick={() => setOpen((s) => !s)}>
          {look.mark}
        </button>
        <input
          dir="auto"
          aria-label={`Name of the ${of}`}
          autoFocus
          readOnly={fixed}
          onFocus={(e) => e.target.select()}
          enterKeyHint="done"
          autoComplete="off"
          value={name}
          onChange={(e) => (onName(e.target.value), setProblem(""))}
        />
        <button type="submit" aria-label={`Save the ${of}`} title="Save (Enter)">
          <Check size={16} />
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {isOpen && children}
    </form>
  );
}

export const Colours = ({ colour, onColour }: { colour: string; onColour: (colour: Colour) => void }) => (
  <div className="task-colours" role="group" aria-label="Colours">
    {COLOURS.map((c) => (
      <button key={c} type="button" aria-pressed={c === colour} aria-label={c} title={c} onClick={() => onColour(c)}>
        <Dot colour={c} />
      </button>
    ))}
  </div>
);
