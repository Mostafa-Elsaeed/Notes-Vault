"use client";

// All tasks of the vault on one page: as a list by day, as a board, as a matrix, or on the days of a month.

import { CalendarDays, ChevronRight, Columns3, Grid2x2, Maximize2, Minimize2, PartyPopper, Pencil, Plus, Rows3, Search, SquareKanban } from "lucide-react";
import { useMemo, useState } from "react";
import { type Option, Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { useWidth } from "@/components/ui/useWidth";
import { useFeature } from "@/lib/features";
import { type BoardBy, columnsOf, matrixOf, type Preset } from "@/lib/tasks/board";
import { setTasksLook, type TasksKind, useTasksLook } from "@/lib/tasks/look";
import { DONE, follow, HABITS, type Group as TaskGroup, groupsAt, placeIn, placesOf, presetOf, tasksAt } from "@/lib/tasks/places";
import { allTasks, idOf, INBOX, listNames, partsOf, type TaskItem, wholeTasks } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { useTasksFolder, useVaultSnapshot } from "./hooks";
import { ReminderHint } from "./Reminders";
import { TaskAdd } from "./TaskAdd";
import { TaskBoard } from "./TaskBoard";
import { TaskCalendar } from "./TaskCalendar";
import { TaskDetail } from "./TaskDetail";
import { askForTask } from "./TaskDialogs";
import { TaskRow, type TaskShown } from "./TaskParts";
import { HabitsPage } from "./HabitsPage";
import { ListEditor, useListLooks } from "./TaskList";
import { placeName, placeOptions, TaskSide } from "./TaskSide";
import { useTemplateFolder } from "./TemplateDialogs";
import { useTaskActions } from "./useTaskActions";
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
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [filter, setFilter] = useState("");
  /** Over everything else in the window. */
  const [full, setFull] = useState(false);
  const { kind: wantedKind, by, place: wantedPlace } = useTasksLook();
  const remindersOn = useFeature("reminders");
  const habitsOn = useFeature("habits");
  /** They have a page of their own, whatever the tasks are shown as. */
  const isHabits = habitsOn && wantedPlace === HABITS;
  const kind = isHabits ? "list" : wantedKind;
  const [measure, width] = useWidth();
  const hasSide = width >= (kind === "list" ? SIDE_FROM : WIDE_SIDE_FROM);
  const hasDetail = width >= (kind === "list" ? DETAIL_FROM : WIDE_DETAIL_FROM);

  /** The number makes a new one of each that is opened, so that nothing typed gets into another task. */
  const [chosen, setChosen] = useState<{ item: TaskItem; nr: number } | null>(null);
  const actions = useTaskActions(hasDetail ? (item) => setChosen((c) => ({ item, nr: (c?.nr ?? 0) + 1 })) : undefined);

  const templates = useTemplateFolder(vault);
  const folder = useTasksFolder(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const [items, lists] = useMemo(() => [allTasks(vault, templates), listNames(vault)], [vault, templates, folder, snapshot]);
  const places = useMemo(() => placesOf(items, lists, habitsOn), [items, lists, habitsOn]);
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

  const shownItem = chosen && follow(items, chosen.item);
  // What is remembered follows the changes, so that it is found again after the next one.
  if (chosen && shownItem && shownItem !== chosen.item) setChosen({ ...chosen, item: shownItem });

  const [editing, setEditing] = useState<{ list: string | null }>();
  const lookOf = useListLooks();
  const editList = (list: string | null) => setEditing({ list });
  const listMenu = (name: string, at: React.MouseEvent) => {
    at.preventDefault();
    ws.showMenu(at, [{ title: "Name and icon", icon: <Pencil size={16} />, onClick: () => editList(name) }], name);
  };

  const shown: TaskShown = { actions, parts, onTag: (tag) => setPlace(`#${tag}`), inOneNote: !!list, lookOf, chosen: hasDetail && shownItem ? idOf(shownItem.path, shownItem.index) : undefined };
  const preset = presetOf(place);
  const here = [...places.days, ...places.lists, ...places.tags, places.done].find((p) => p.id === place)!;
  const title = here.id.startsWith("#") ? here.name : `${here.emoji ? `${here.emoji} ` : ""}${placeName(here)}`;
  const open = here.id === DONE ? whole.length : here.open;
  const onAdd = (more: Preset) => askForTask({ ...preset, ...more });
  const editor = editing && <ListEditor key={editing.list} list={editing.list} lookOf={lookOf} onSaved={setPlace} onClose={() => setEditing((e) => (e === editing ? undefined : e))} />;
  return (
    <div
      ref={measure}
      className={`tasks-view is-${kind}${full ? " is-full" : ""}`}
      onKeyDown={(e) => e.key === "Escape" && setFull(false)}
    >
      {hasSide && <TaskSide places={places} place={place} lookOf={lookOf} onPlace={setPlace} editing={editing} onEdit={editList} editor={editor} onListMenu={listMenu} />}
      <div className="tasks-main" data-scroll="y">
        <header className="tasks-head">
          {hasSide ? (
            <h1 dir="auto">
              {title} <span className="tree-item-flair">{isHabits ? `${open} for today` : `${open} ${open === 1 ? "task" : "tasks"}`}</span>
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
          )}
          <div className="tasks-bar" role="toolbar" aria-label="View">
            {!isHabits && (
              <label className="tasks-filter">
                <Search size={16} />
                <input type="search" aria-label="Filter tasks" placeholder="Filter tasks" value={filter} onChange={(e) => setFilter(e.target.value)} />
              </label>
            )}
            {kind === "board" && <Select aria-label="Columns" value={by} options={COLUMNS} onChange={(value) => setTasksLook({ by: value })} />}
            {!isHabits && (
              <div className="tasks-kinds">
                {KINDS.map(({ id, name, icon }) => (
                  <button key={id} aria-pressed={kind === id} title={name} aria-label={name} onClick={() => setTasksLook({ kind: id })}>
                    {icon}
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            )}
            <button className="clickable-icon tasks-full" aria-pressed={full} aria-label="Full screen" title={full ? "Leave full screen (Escape)" : "Full screen"} onClick={() => setFull((f) => !f)}>
              {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </div>
        </header>
        <div className="tasks-page">
          {!isHabits && <TaskAdd key={`add ${place}`} preset={preset} />}
          {remindersOn && <ReminderHint items={items} />}
          {isHabits ? (
            <HabitsPage items={items} actions={actions} />
          ) : kind === "board" ? (
            <TaskBoard items={whole} columns={columnsOf(whole, by, list ? [list] : lists)} onAdd={onAdd} {...shown} />
          ) : kind === "matrix" ? (
            <TaskBoard items={whole} columns={matrixOf(whole)} isMatrix onAdd={onAdd} {...shown} />
          ) : kind === "calendar" ? (
            <TaskCalendar items={whole} onAdd={onAdd} {...shown} />
          ) : (
            <TaskGroups key={`list ${place}`} items={wanted} place={place} filtered={!!filter} shown={shown} />
          )}
        </div>
      </div>
      {hasDetail && chosen && (
        <TaskDetail
          key={chosen.nr}
          item={chosen.item}
          parts={partsOf(items, chosen.item)}
          lookOf={lookOf}
          isGone={!shownItem}
          actions={actions}
          // The one before may still be saving when another one is open.
          onMoved={(item) => setChosen((c) => (c?.nr === chosen.nr ? item && { ...c, item } : c))}
          onClose={() => setChosen(null)}
        />
      )}
    </div>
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
