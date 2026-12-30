"use client";

// All tasks of the vault on one page: as a list by day, as a board, as a matrix, or on the days of a month.

import { CalendarDays, ChevronRight, Columns3, Grid2x2, PartyPopper, Pencil, Plus, Rows3, SquareKanban } from "@/components/ui/appIcons";
import { useMemo, useState } from "react";
import { type Option, Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { useWidth } from "@/components/ui/useWidth";
import { useFeature } from "@/lib/features";
import { type BoardBy, columnsOf, matrixOf } from "@/lib/tasks/board";
import { setTasksLook, type TasksKind, useTasksLook } from "@/lib/tasks/look";
import { listsWithout } from "@/lib/tasks/habits";
import { DONE, type Group as TaskGroup, groupsAt, placeIn, placesOf, presetOf, tasksAt } from "@/lib/tasks/places";
import { idOf, INBOX, type TaskItem, wholeTasks } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { ReminderHint } from "./Reminders";
import { TaskAdd, useLists } from "./TaskAdd";
import { TaskBoard } from "./TaskBoard";
import { TaskCalendar } from "./TaskCalendar";
import { TaskRow, type TaskShown } from "./TaskParts";
import { TaskFilter, TaskPage, useTaskPane } from "./TaskPage";
import { ListEditor, useListLooks } from "./TaskList";
import { placeName, placeOptions, TaskSide } from "./TaskSide";
import { useTaskItems } from "./useTaskItems";
import { useWorkspace } from "./WorkspaceContext";

const KINDS: { id: TasksKind; name: string; icon: React.ReactNode }[] = [
  { id: "list", name: "List", icon: <Rows3 size={16} /> },
  { id: "board", name: "Board", icon: <SquareKanban size={16} /> },
  { id: "matrix", name: "Matrix", icon: <Grid2x2 size={16} /> },
  { id: "calendar", name: "Calendar", icon: <CalendarDays size={16} /> },
];
const COLUMNS: Option<BoardBy>[] = [
  { value: "status", label: "Status", icon: <Columns3 size={16} /> },
  { value: "priority", label: "Priority", icon: <Columns3 size={16} /> },
  { value: "list", label: "List", icon: <Columns3 size={16} /> },
];

/** From here on, the places are at the side, and a task opens beside the list. */
const SIDE_FROM = 700;
/** The board and the calendar need the room themselves. */
const WIDE_SIDE_FROM = 1000;
const DETAIL_FROM = 1000;
const WIDE_DETAIL_FROM = 1250;

export function TasksView() {
  const ws = useWorkspace();
  const [filter, setFilter] = useState("");
  const { kind, by, place: wantedPlace } = useTasksLook();
  const remindersOn = useFeature("reminders");
  const [measure, width] = useWidth();
  const hasSide = width >= (kind === "list" ? SIDE_FROM : WIDE_SIDE_FROM);
  const hasDetail = width >= (kind === "list" ? DETAIL_FROM : WIDE_DETAIL_FROM);

  const { tasks: items, all } = useTaskItems();
  const allLists = useLists();
  const lists = useMemo(() => listsWithout(allLists, items), [allLists, items]);
  const places = useMemo(() => placesOf(items, lists), [items, lists]);
  const place = placeIn(places, wantedPlace);
  const setPlace = (id: string) => setTasksLook({ place: id });
  const list = lists.includes(place) ? place : null;
  const wanted = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return tasksAt(items, place).filter((i) => {
      const text = `${i.task.body} ${stem(i.path)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [items, place, filter]);
  const { whole, parts } = useMemo(() => wholeTasks(wanted), [wanted]);

  const [editing, setEditing] = useState<{ list: string | null }>();
  const lookOf = useListLooks();
  const { actions, pane, chosen } = useTaskPane(all, lookOf, hasDetail);
  const editList = (list: string | null) => setEditing({ list });
  const listMenu = (name: string, at: React.MouseEvent) => {
    at.preventDefault();
    ws.showMenu(at, [{ title: "Name and icon", icon: <Pencil size={16} />, onClick: () => editList(name) }], name);
  };

  const shown: TaskShown = { actions, parts, onTag: (tag) => setPlace(`#${tag}`), inOneNote: !!list, lookOf, chosen };
  const preset = presetOf(place);
  const here = [...places.days, ...places.lists, ...places.tags, places.done].find((p) => p.id === place)!;
  const title = here.id.startsWith("#") ? here.name : `${here.emoji ? `${here.emoji} ` : ""}${placeName(here)}`;
  const open = here.id === DONE ? whole.length : here.open;
  const editor = editing && <ListEditor key={editing.list} list={editing.list} lookOf={lookOf} onSaved={setPlace} onClose={() => setEditing((e) => (e === editing ? undefined : e))} />;
  return (
    <TaskPage
      measure={measure}
      kind={kind}
      side={hasSide && <TaskSide places={places} place={place} lookOf={lookOf} onPlace={setPlace} editing={editing} onEdit={editList} editor={editor} onListMenu={listMenu} />}
      title={
        hasSide ? (
          <h1 dir="auto">
            {title} <span className="tree-item-flair">{`${open} ${open === 1 ? "task" : "tasks"}`}</span>
          </h1>
        ) : (
          <div className="tasks-where">
            <Select className="tasks-show" aria-label="Show" value={place} options={placeOptions(places, lookOf)} onChange={setPlace} />
            {list && list !== INBOX && (
              <button className="clickable-icon" aria-label={`Change ${list}`} title="Name and icon" onClick={() => editList(list)}>
                <Pencil size={18} />
              </button>
            )}
            <button className="clickable-icon" aria-label="Add a list" title="Add a list" onClick={() => editList(null)}>
              <Plus size={18} />
            </button>
            {editor}
          </div>
        )
      }
      tools={
        <>
          <TaskFilter of="tasks" value={filter} onChange={setFilter} />
          {kind === "board" && <Select aria-label="Columns" value={by} options={COLUMNS} onChange={(value) => setTasksLook({ by: value })} />}
          <div className="tasks-kinds">
            {KINDS.map(({ id, name, icon }) => (
              <button key={id} aria-pressed={kind === id} title={name} aria-label={name} onClick={() => setTasksLook({ kind: id })}>
                {icon}
                <span>{name}</span>
              </button>
            ))}
          </div>
        </>
      }
      pane={pane}
    >
      <TaskAdd key={`add ${place}`} preset={preset} />
      {remindersOn && <ReminderHint items={items} />}
      {kind === "board" ? (
        <TaskBoard items={whole} columns={columnsOf(whole, by, list ? [list] : lists)} preset={preset} {...shown} />
      ) : kind === "matrix" ? (
        <TaskBoard items={whole} columns={matrixOf(whole)} isMatrix preset={preset} {...shown} />
      ) : kind === "calendar" ? (
        <TaskCalendar items={whole} preset={preset} {...shown} />
      ) : (
        <TaskGroups key={`list ${place}`} items={wanted} place={place} filtered={!!filter} shown={shown} />
      )}
    </TaskPage>
  );
}

function TaskGroups({ items, place, filtered, shown }: { items: TaskItem[]; place: string; filtered: boolean; shown: TaskShown }) {
  const groups = useMemo(() => groupsAt(items, place), [items, place]);
  const empty = groups.every((g) => g.closed);
  return (
    <>
      {empty && <p className="tasks-empty"><PartyPopper size={24} />{filtered ? "No task here has these words." : place === DONE ? "Nothing is done yet." : "Nothing to do here. Write a task above."}</p>}
      {groups.map((g) => (
        <Group key={g.title} {...g} shown={shown} />
      ))}
    </>
  );
}

function Group({ title, items, shown, closed, isLate }: TaskGroup & { shown: TaskShown }) {
  const [open, setOpen] = useState(!closed);
  const { some, more } = useSome(items, 100);
  return (
    <section className={`task-group${isLate ? " is-late" : ""}`} aria-label={title}>
      <h2>
        <button aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={16} className={open ? "is-open" : ""} />
          {title} <span className="tree-item-flair">{items.length}</span>
        </button>
      </h2>
      {open && (
        <>
          <ul>
            {some.map((item) => (
              <TaskRow key={idOf(item.path, item.index)} item={item} {...shown} />
            ))}
          </ul>
          {more}
        </>
      )}
    </section>
  );
}
