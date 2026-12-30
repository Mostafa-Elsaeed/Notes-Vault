"use client";

// The places at the side of the page with tasks: days, lists and tags.

import { CalendarDays, CalendarRange, CircleCheck, Files, Hash, Inbox, Layers, Pencil, Plus } from "@/components/ui/appIcons";
import { Fragment, type ReactNode } from "react";
import type { Option } from "@/components/ui/Select";
import { ALL, DONE, LISTS, type Place, type Places, TODAY, WEEK } from "@/lib/tasks/places";
import { INBOX } from "@/lib/tasks/vault";
import { ListMark, type LookOf } from "./TaskList";

const ICONS: Record<string, ReactNode> = {
  [TODAY]: <CalendarDays size={16} />,
  [WEEK]: <CalendarRange size={16} />,
  [ALL]: <Files size={16} />,
  [LISTS]: <Layers size={16} />,
  [INBOX]: <Inbox size={16} />,
  [DONE]: <CircleCheck size={16} />,
};
function iconOf({ id, emoji }: Place, lookOf: LookOf) {
  if (ICONS[id]) return ICONS[id];
  if (id.startsWith("#")) return <Hash size={16} />;
  const look = lookOf(id);
  return emoji && !look.icon ? <span className="task-place-emoji">{emoji}</span> : <ListMark look={look} />;
}
/** The icon of a tag is its sign. */
export const placeName = ({ id, name }: Place) => (id.startsWith("#") ? name.slice(1) : name);

/** The same places for a narrow page. */
export const placeOptions = ({ days, lists, tags, done }: Places, lookOf: LookOf): Option<string>[] =>
  [...days, ...lists, ...tags, done].map((p) => ({ value: p.id, label: placeName(p), icon: iconOf(p, lookOf), hint: p.open || undefined }));

interface PlaceButtonProps {
  place: Pick<Place, "id" | "open">;
  name: string;
  icon: ReactNode;
  isHere: boolean;
  onClick: () => void;
  onMenu?: (at: React.MouseEvent) => void;
}
/** One line at the side, also of the page with the habits. */
export const PlaceButton = ({ place: { id, open }, name, icon, isHere, onClick, onMenu }: PlaceButtonProps) => (
  <button className={`task-place is-${id.startsWith("/") ? id.slice(1) : "other"}`} aria-current={isHere || undefined} onClick={onClick} onContextMenu={onMenu}>
    {icon}
    <span className="task-place-name" dir="auto">
      {name}
    </span>
    {open > 0 && <span className="task-place-open">{open}</span>}
  </button>
);

interface TaskSideProps {
  places: Places;
  place: string;
  lookOf: LookOf;
  onPlace: (id: string) => void;
  /** The list that is changed, null for a new one. */
  editing?: { list: string | null };
  onEdit: (list: string | null) => void;
  /** The line in place of the list that is changed. */
  editor: ReactNode;
  onListMenu: (list: string, at: React.MouseEvent) => void;
}

export function TaskSide({ places, place, lookOf, onPlace, editing, onEdit, editor, onListMenu }: TaskSideProps) {
  const button = (p: Place, onMenu?: (at: React.MouseEvent) => void) => (
    <PlaceButton key={p.id} place={p} name={placeName(p)} icon={iconOf(p, lookOf)} isHere={p.id === place} onClick={() => onPlace(p.id)} onMenu={onMenu} />
  );
  return (
    <nav className="tasks-side" aria-label="Places">
      <h2>Views</h2>
      {places.days.map((p) => button(p))}
      {button(places.done)}
      <h2>
        My lists
        <button aria-label="Add a list" title="Add a list" onClick={() => onEdit(null)}>
          <Plus size={16} />
        </button>
      </h2>
      {places.lists.map((p) =>
        p.id === LISTS ? (
          <Fragment key={p.id}>
            {editing?.list === null && editor}
            {button(p)}
          </Fragment>
        ) : p.id === INBOX ? (
          button(p)
        ) : editing?.list === p.id ? (
          <Fragment key={p.id}>{editor}</Fragment>
        ) : (
          <div key={p.id} className="task-place-line" onDoubleClick={() => onEdit(p.id)}>
            {button(p, (at) => onListMenu(p.id, at))}
            <button className="clickable-icon" aria-label={`Change ${p.name}`} title="Name and icon" onClick={() => onEdit(p.id)}>
              <Pencil size={14} />
            </button>
          </div>
        ),
      )}
      <h2>Tags</h2>
      {places.tags.length ? places.tags.map((p) => button(p)) : <p>Write #work in a task to give it a tag.</p>}
    </nav>
  );
}
