"use client";

// The places at the side of the page with tasks: days, lists and tags.

import { CalendarDays, CalendarRange, CircleCheck, Files, Hash, Inbox, Layers, Pencil, Plus } from "@/components/ui/appIcons";
import { Fragment, type ReactNode } from "react";
import type { Option } from "@/components/ui/Select";
import { ALL, DONE, LISTS, type Place, type Places, TODAY, WEEK } from "@/lib/tasks/places";
import { INBOX, listName } from "@/lib/tasks/lists";
import { type ListEditing, ListMark, type LookOf } from "./TaskList";

const ICONS: Record<string, ReactNode> = {
  [TODAY]: <CalendarDays size={16} />,
  [WEEK]: <CalendarRange size={16} />,
  [ALL]: <Files size={16} />,
  [LISTS]: <Layers size={16} />,
  [INBOX]: <Inbox size={16} />,
  [DONE]: <CircleCheck size={16} />,
};
export function iconOf({ id, emoji }: Place, lookOf: LookOf) {
  if (ICONS[listName(id)]) return ICONS[listName(id)];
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

interface ListPlacesProps {
  lists: Place[];
  /** The one that is shown. */
  place: string;
  lookOf: LookOf;
  onPlace: (id: string) => void;
  editing: ListEditing;
  /** Below them. */
  children?: ReactNode;
}
/** The lists, which can be added and changed right there. */
export function ListPlaces({ lists, place, lookOf, onPlace, editing, children }: ListPlacesProps) {
  return (
    <>
      <h2>
        My lists
        <button aria-label="Add a list" title="Add a list" onClick={() => editing.edit(null)}>
          <Plus size={16} />
        </button>
      </h2>
      {lists.map((p) => {
        const canChange = listName(p.id) !== INBOX;
        const button = <PlaceButton key={p.id} place={p} name={p.name} icon={iconOf(p, lookOf)} isHere={p.id === place} onClick={() => onPlace(p.id)} onMenu={canChange ? (at) => editing.menu(p.id, at) : undefined} />;
        if (!canChange) return button;
        if (editing.list === p.id) return <Fragment key={p.id}>{editing.editor}</Fragment>;
        return (
          <div key={p.id} className="task-place-line" onDoubleClick={() => editing.edit(p.id)}>
            {button}
            <button className="clickable-icon" aria-label={`Change ${p.name}`} title="Name and icon" onClick={() => editing.edit(p.id)}>
              <Pencil size={14} />
            </button>
          </div>
        );
      })}
      {editing.list === null && editing.editor}
      {children}
    </>
  );
}

interface TaskSideProps {
  places: Places;
  place: string;
  lookOf: LookOf;
  onPlace: (id: string) => void;
  editing: ListEditing;
}

export function TaskSide({ places, place, lookOf, onPlace, editing }: TaskSideProps) {
  const button = (p: Place) => <PlaceButton key={p.id} place={p} name={placeName(p)} icon={iconOf(p, lookOf)} isHere={p.id === place} onClick={() => onPlace(p.id)} />;
  return (
    <nav className="tasks-side" aria-label="Places">
      <h2>Views</h2>
      {places.days.map(button)}
      {button(places.done)}
      <ListPlaces lists={places.lists.filter((p) => p.id !== LISTS)} place={place} lookOf={lookOf} onPlace={onPlace} editing={editing}>
        {places.lists.filter((p) => p.id === LISTS).map(button)}
      </ListPlaces>
      <h2>Tags</h2>
      {places.tags.length ? places.tags.map(button) : <p>Write #work in a task to give it a tag.</p>}
    </nav>
  );
}
