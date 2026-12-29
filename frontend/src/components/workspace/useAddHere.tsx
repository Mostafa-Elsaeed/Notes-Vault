"use client";

import { useRef, useState } from "react";
import type { Preset } from "@/lib/tasks/board";
import { TaskAdd } from "./TaskAdd";

/** The field for a new task right where it belongs, such as in a column. It stays for the next task until it is left. */
export function useAddHere(preset: Preset) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ask = () => {
    setOpen(true);
    // It can be there already, with a text that was not added yet.
    box.current?.querySelector("input")?.focus();
  };
  const field = isOpen && (
    // A day of the calendar takes a click as a wish for another task.
    <div ref={box} className="task-add-here" onClick={(e) => e.stopPropagation()}>
      <TaskAdd preset={preset} autoFocus onLeave={() => setOpen(false)} />
    </div>
  );
  return { ask, field };
}
