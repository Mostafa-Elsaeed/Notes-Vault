"use client";

// What the note of a task or a habit says about it, in plain words, under its title. It is worked out from the symbols in its first line
// each time, so it can say "today". Not when the note itself has the sentence: see lib/tasks/description.ts.

import { useCallback, useMemo, useState } from "react";
import { Info } from "@/components/ui/appIcons";
import { isDescribed } from "@/lib/tasks/description";
import { noteSentence } from "@/lib/tasks/sentence";

interface NoteText {
  path: string;
  content: string;
}

const saysOf = (source: string, isHabit: boolean) => (isDescribed(source) ? null : noteSentence(source, isHabit));

/** @param isEditing The text in the editor is newer than the one that was loaded. */
export function useTaskSays(loaded: NoteText | null, { isTask, isHabit, isEditing }: { isTask: boolean; isHabit: boolean; isEditing: boolean }) {
  const [typed, setTyped] = useState<{ path: string; says: string | null } | null>(null);
  const written = useMemo(() => (isTask && loaded ? saysOf(loaded.content, isHabit) : null), [isTask, isHabit, loaded]);
  /** With each change of the text. Only another sentence draws the note again. */
  const onText = useCallback(
    (path: string, text: string) => {
      const says = isTask ? saysOf(text, isHabit) : null;
      setTyped((was) => (was?.path === path && was.says === says ? was : { path, says }));
    },
    [isTask, isHabit],
  );
  const says = isTask && isEditing && typed && typed.path === loaded?.path ? typed.says : written;
  return { says, onText };
}

export function TaskSays({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <div className="task-note-says">
      <Info size={15} aria-hidden="true" />
      <p dir="auto">{children}</p>
    </div>
  );
}
