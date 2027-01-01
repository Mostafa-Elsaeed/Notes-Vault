"use client";

import { type ReactNode, useEffect, useRef } from "react";
import type { Mark } from "@/lib/tasks/typedText";

interface ColouredProps {
  text: string;
  marks: Mark[];
  /** Where the suggestions belong. */
  at: number | null;
  setAt: (el: HTMLElement | null) => void;
  field: HTMLInputElement | null;
}

/** The colours behind the text of the field, which cannot have any itself. */
export function Coloured({ text, marks, at, setAt, field }: ColouredProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const follow = () => box.current && field && (box.current.scrollLeft = field.scrollLeft);
    follow();
    field?.addEventListener("scroll", follow);
    return () => field?.removeEventListener("scroll", follow);
  }, [field, text]);
  const parts: ReactNode[] = [];
  let from = 0;
  const upTo = (to: number) => {
    if (at !== null && at >= from && at < to) {
      parts.push(text.slice(from, at), <span key="at" ref={setAt} />);
      from = at;
    }
    parts.push(text.slice(from, to));
    from = to;
  };
  for (const m of marks) {
    upTo(m.from);
    // The symbol that is typed can be understood already, such as a "!".
    if (at === m.from) parts.push(<span key="at" ref={setAt} />);
    parts.push(
      <mark key={m.from} className={`is-${m.kind}`}>
        {text.slice(m.from, m.to)}
      </mark>,
    );
    from = m.to;
  }
  upTo(text.length);
  return (
    <div ref={box} className="task-add-colours" dir="auto" aria-hidden="true">
      {parts}
    </div>
  );
}
