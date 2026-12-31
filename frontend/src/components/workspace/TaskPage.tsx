"use client";

// What the page with the tasks and the one with the habits have in common: the title, the tools, the full screen, and the task that opens at the side.

import { CalendarDays, Grid2x2, Maximize2, Minimize2, Rows3, Search, SquareKanban } from "@/components/ui/appIcons";
import { type ReactNode, type Ref, useState } from "react";
import { type Option, Select } from "@/components/ui/Select";
import type { PageKind } from "@/lib/tasks/look";
import { follow } from "@/lib/tasks/places";
import { idOf, partsOf, type TaskItem } from "@/lib/tasks/vault";
import { TaskDetail } from "./TaskDetail";
import { ListButtons, type ListEditing, type LookOf } from "./TaskList";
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

const KINDS: { id: PageKind; name: string; icon: ReactNode }[] = [
  { id: "list", name: "List", icon: <Rows3 size={16} /> },
  { id: "board", name: "Board", icon: <SquareKanban size={16} /> },
  { id: "matrix", name: "Matrix", icon: <Grid2x2 size={16} /> },
  { id: "calendar", name: "Calendar", icon: <CalendarDays size={16} /> },
];

interface PageToolsProps {
  /** "tasks" or "habits". */
  of: string;
  filter: string;
  onFilter: (text: string) => void;
  kind: PageKind;
  onKind: (kind: PageKind) => void;
  /** More to choose, for some of them. */
  children?: ReactNode;
}

/** What is shown, and how. */
export const PageTools = ({ of, filter, onFilter, kind, onKind, children }: PageToolsProps) => (
  <div className="tasks-bar" role="toolbar" aria-label="View">
    <label className="tasks-filter">
      <Search size={16} />
      <input type="search" aria-label={`Filter ${of}`} placeholder={`Filter ${of}`} value={filter} onChange={(e) => onFilter(e.target.value)} />
    </label>
    {children}
    <div className="tasks-kinds">
      {KINDS.map(({ id, name, icon }) => (
        <button key={id} aria-pressed={kind === id} title={name} aria-label={name} onClick={() => onKind(id)}>
          {icon}
          <span>{name}</span>
        </button>
      ))}
    </div>
  </div>
);

interface PageTitleProps {
  name: string;
  /** Behind it, such as how many there are. */
  hint: string;
  /** The places to choose from, where they have no room at the side. */
  places: Option<string>[] | null;
  place: string;
  onPlace: (id: string) => void;
  /** The list that is shown, which can be changed. */
  list: string | null;
  editing: ListEditing;
}

export const PageTitle = ({ name, hint, places, place, onPlace, list, editing }: PageTitleProps) =>
  places ? (
    <div className="tasks-where">
      <Select className="tasks-show" aria-label="Show" value={place} options={places} onChange={onPlace} />
      <ListButtons list={list} editing={editing} />
    </div>
  ) : (
    <h1 dir="auto">
      {name} <span className="tree-item-flair">{hint}</span>
    </h1>
  );

interface TaskPageProps {
  /** For its width. */
  measure: Ref<HTMLDivElement>;
  kind: string;
  /** Beside it, at the left. */
  side?: ReactNode;
  title: ReactNode;
  pane: ReactNode;
  /** The field for a new one, the tools, and what is shown. */
  children: ReactNode;
}

export function TaskPage({ measure, kind, side, title, pane, children }: TaskPageProps) {
  /** Over everything else in the window. */
  const [full, setFull] = useState(false);
  return (
    <div ref={measure} className={`tasks-view is-${kind}${full ? " is-full" : ""}`} onKeyDown={(e) => e.key === "Escape" && setFull(false)}>
      {side}
      <div className="tasks-main" data-scroll="y">
        <div className="tasks-page">
          <header className="tasks-head">
            {title}
            <button className="clickable-icon tasks-full" aria-pressed={full} aria-label="Full screen" title={full ? "Leave full screen (Escape)" : "Full screen"} onClick={() => setFull((f) => !f)}>
              {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </header>
          {children}
        </div>
      </div>
      {pane}
    </div>
  );
}
