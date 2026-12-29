"use client";

// The places at the side of the page with tasks: days, lists and tags.

import { CalendarDays, CalendarRange, CircleCheck, CirclePlus, Files, Hash, Inbox, Layers } from "lucide-react";
import type { ReactNode } from "react";
import type { Option } from "@/components/ui/Select";
import { ALL, DONE, LISTS, type Place, type Places, TODAY, WEEK } from "@/lib/tasks/places";
import { INBOX } from "@/lib/tasks/vault";
import { type ColourOf, Dot } from "./TaskList";

const ICONS: Record<string, ReactNode> = {
  [TODAY]: <CalendarDays size={16} />,
  [WEEK]: <CalendarRange size={16} />,
  [ALL]: <Files size={16} />,
  [LISTS]: <Layers size={16} />,
  [INBOX]: <Inbox size={16} />,
  [DONE]: <CircleCheck size={16} />,
};
function iconOf({ id, emoji }: Place, colourOf: ColourOf) {
  if (emoji) return <span className="task-place-emoji">{emoji}</span>;
  return ICONS[id] ?? (id.startsWith("#") ? <Hash size={16} /> : <Dot colour={colourOf(id)} />);
}
/** The icon of a tag is its sign. */
export const placeName = ({ id, name }: Place) => (id.startsWith("#") ? name.slice(1) : name);

/** The same places for a narrow page. */
export const placeOptions = ({ days, lists, tags, done }: Places, colourOf: ColourOf): Option<string>[] =>
  [...days, ...lists, ...tags, done].map((p) => ({ value: p.id, label: placeName(p), icon: iconOf(p, colourOf), hint: p.open || undefined }));

interface TaskSideProps {
  places: Places;
  place: string;
  colourOf: ColourOf;
  onPlace: (id: string) => void;
  onNewList: () => void;
  onListMenu: (list: string, at: React.MouseEvent) => void;
}

export function TaskSide({ places, place, colourOf, onPlace, onNewList, onListMenu }: TaskSideProps) {
  const button = (p: Place, onMenu?: (at: React.MouseEvent) => void) => (
    <button key={p.id} className={`task-place is-${p.id.startsWith("/") ? p.id.slice(1) : "other"}`} aria-current={p.id === place || undefined} onClick={() => onPlace(p.id)} onContextMenu={onMenu}>
      {iconOf(p, colourOf)}
      <span className="task-place-name" dir="auto">
        {placeName(p)}
      </span>
      {p.open > 0 && <span className="task-place-open">{p.open}</span>}
    </button>
  );
  return (
    <nav className="tasks-side" aria-label="Places">
      {places.days.map((p) => button(p))}
      {button(places.done)}
      <h2>Lists</h2>
      {places.lists.map((p) => button(p, p.id === INBOX || p.id === LISTS ? undefined : (at) => onListMenu(p.id, at)))}
      <button className="task-place" onClick={onNewList}>
        <CirclePlus size={16} />
        <span className="task-place-name">Add a list</span>
      </button>
      <h2>Tags</h2>
      {places.tags.length ? places.tags.map((p) => button(p)) : <p>Write #work in a task to give it a tag.</p>}
    </nav>
  );
}
