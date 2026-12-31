"use client";

// What a task or a habit is, in plain words, in a box of its own: under the title of its note, and above its description beside the list. It is worked out from the symbols in its first line
// and not written into the file, so that it cannot say something else than they do.

import { useCallback, useMemo, useState } from "react";
import { Info } from "@/components/ui/appIcons";
import { noteSentence } from "@/lib/tasks/sentence";

interface NoteText {
  path: string;
  content: string;
}

/** @param isEditing The text in the editor is newer than the one that was loaded. */
export function useTaskSays(loaded: NoteText | null, { isTask, isHabit, isEditing }: { isTask: boolean; isHabit: boolean; isEditing: boolean }) {
  const [typed, setTyped] = useState<{ path: string; says: string | null } | null>(null);
  const written = useMemo(() => (isTask && loaded ? noteSentence(loaded.content, isHabit) : null), [isTask, isHabit, loaded]);
  /** With each change of the text. Only another sentence draws the note again. */
  const onText = useCallback(
    (path: string, text: string) => {
      const says = isTask ? noteSentence(text, isHabit) : null;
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
    <section className="task-says" aria-label="Human conversion">
      <h3>
        <Info size={14} aria-hidden="true" /> Human conversion
      </h3>
      <p dir="auto">{children}</p>
    </section>
  );
}
