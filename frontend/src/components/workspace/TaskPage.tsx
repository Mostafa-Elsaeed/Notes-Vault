"use client";

// What the page with the tasks and the one with the habits have in common: the head, the full screen, and the task that opens at the side.

import { Maximize2, Minimize2, Search } from "@/components/ui/appIcons";
import { type ReactNode, type Ref, useState } from "react";
import { follow } from "@/lib/tasks/places";
import { idOf, partsOf, type TaskItem } from "@/lib/tasks/vault";
import { TaskDetail } from "./TaskDetail";
import type { LookOf } from "./TaskList";
import { type TaskActions, useTaskActions } from "./useTaskActions";

/** The task that is open beside the page. Without room for it, tasks open in a window.
 *  @param items All of them: a task can become a habit while it is open, and the other way round. */
export function useTaskPane(items: TaskItem[], lookOf: LookOf, hasRoom: boolean, extraOf?: (item: TaskItem, actions: TaskActions) => ReactNode) {
  /** The number makes a new one of each that is opened, so that nothing typed gets into another task. */
  const [chosen, setChosen] = useState<{ item: TaskItem; nr: number } | null>(null);
  const actions = useTaskActions(hasRoom ? (item) => setChosen((c) => ({ item, nr: (c?.nr ?? 0) + 1 })) : undefined);
  const shown = chosen && follow(items, chosen.item);
  // What is remembered follows the changes, so that it is found again after the next one.
  if (chosen && shown && shown !== chosen.item) setChosen({ ...chosen, item: shown });
  const pane = hasRoom && chosen && (
    <TaskDetail
      key={chosen.nr}
      item={chosen.item}
      parts={partsOf(items, chosen.item)}
      lookOf={lookOf}
      isGone={!shown}
      actions={actions}
      extra={extraOf?.(shown ?? chosen.item, actions)}
      // The one before may still be saving when another one is open.
      onMoved={(item) => setChosen((c) => (c?.nr === chosen.nr ? item && { ...c, item } : c))}
      onClose={() => setChosen(null)}
    />
  );
  return { actions, pane, chosen: hasRoom && shown ? idOf(shown.path, shown.index) : undefined };
}

export const TaskFilter = ({ of, value, onChange }: { of: string; value: string; onChange: (text: string) => void }) => (
  <label className="tasks-filter">
    <Search size={16} />
    <input type="search" aria-label={`Filter ${of}`} placeholder={`Filter ${of}`} value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

interface TaskPageProps {
  /** For its width. */
  measure: Ref<HTMLDivElement>;
  kind: string;
  /** Beside it, at the left. */
  side?: ReactNode;
  title: ReactNode;
  /** In the bar at the top. */
  tools?: ReactNode;
  pane: ReactNode;
  children: ReactNode;
}

export function TaskPage({ measure, kind, side, title, tools, pane, children }: TaskPageProps) {
  /** Over everything else in the window. */
  const [full, setFull] = useState(false);
  return (
    <div ref={measure} className={`tasks-view is-${kind}${full ? " is-full" : ""}`} onKeyDown={(e) => e.key === "Escape" && setFull(false)}>
      {side}
      <div className="tasks-main" data-scroll="y">
        <header className="tasks-head">
          {title}
          <div className="tasks-bar" role="toolbar" aria-label="View">
            {tools}
            <button className="clickable-icon tasks-full" aria-pressed={full} aria-label="Full screen" title={full ? "Leave full screen (Escape)" : "Full screen"} onClick={() => setFull((f) => !f)}>
              {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </div>
        </header>
        <div className="tasks-page">{children}</div>
      </div>
      {pane}
    </div>
  );
}
