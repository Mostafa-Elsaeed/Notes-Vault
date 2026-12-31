"use client";

// All tasks of the vault on one page: as a list by day, as a board, as a matrix, or in a calendar.

import { ChevronRight, Columns3, PartyPopper } from "@/components/ui/appIcons";
import { useMemo, useState } from "react";
import { type Option, Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { useWidth } from "@/components/ui/useWidth";
import { useFeature } from "@/lib/features";
import { type BoardBy, columnsOf, matrixOf } from "@/lib/tasks/board";
import { doneDays } from "@/lib/tasks/doneDays";
import { tasksLook } from "@/lib/tasks/look";
import { DONE, type Group as TaskGroup, doneGroups, groupsAt, placeIn, placesOf, presetOf, tasksAt } from "@/lib/tasks/places";
import { idOf, isWhole, type TaskItem, wholeTasks } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { ReminderHint } from "./Reminders";
import { TaskAdd } from "./TaskAdd";
import { useLists } from "./useQuickAdd";
import { StatusBoard, TaskBoard } from "./TaskBoard";
import { TaskCalendar } from "./TaskCalendar";
import { DoneAgainRow, TaskRow, type TaskShown } from "./TaskParts";
import { PageTitle, PageTools, TaskPage, useTaskPane } from "./TaskPage";
import { useListEditor, useListLooks } from "./TaskList";
import { placeName, placeOptions, TaskSide } from "./TaskSide";
import { useStatuses } from "./useStatuses";
import { useTaskItems } from "./useTaskItems";
import { useWorkspace } from "./WorkspaceContext";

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

export function TasksView({ tile }: { tile: string }) {
  const [filter, setFilter] = useState("");
  const { kind, by, span, place: wantedPlace } = tasksLook.use(tile);
  const remindersOn = useFeature("reminders");
  const [measure, width] = useWidth();
  const hasSide = width >= (kind === "list" ? SIDE_FROM : WIDE_SIDE_FROM);
  const hasDetail = width >= (kind === "list" ? DETAIL_FROM : WIDE_DETAIL_FROM);

  const { tasks: items, all } = useTaskItems();
  const lists = useLists();
  const places = useMemo(() => placesOf(items, lists), [items, lists]);
  const place = placeIn(places, wantedPlace);
  const setPlace = (id: string) => tasksLook.set(tile, { place: id });
  const list = lists.includes(place) ? place : null;
  const hasWords = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return (i: TaskItem) => {
      const text = `${i.task.body} ${stem(i.path)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
  }, [filter]);
  const wanted = useMemo(() => tasksAt(items, place).filter(hasWords), [items, place, hasWords]);
  /** The days on which they were done are in their notes. */
  const repeating = useMemo(() => (place === DONE ? items.filter((i) => isWhole(i) && !i.done && i.task.repeat && hasWords(i)) : []), [items, place, hasWords]);
  const { whole, parts } = useMemo(() => wholeTasks(wanted), [wanted]);

  const lookOf = useListLooks();
  const statuses = useStatuses();
  const { actions, pane, chosen } = useTaskPane(all, lookOf, hasDetail);
  const editing = useListEditor(lookOf, setPlace);

  const shown: TaskShown = { actions, parts, onTag: (tag) => setPlace(`#${tag}`), inOneNote: !!list, lookOf, chosen };
  const preset = presetOf(place);
  const here = [...places.days, ...places.lists, ...places.tags, places.done].find((p) => p.id === place)!;
  const title = here.id.startsWith("#") ? here.name : `${here.emoji ? `${here.emoji} ` : ""}${placeName(here)}`;
  const open = here.id === DONE ? whole.length : here.open;
  return (
    <TaskPage
      measure={measure}
      kind={kind}
      side={hasSide && <TaskSide places={places} place={place} lookOf={lookOf} onPlace={setPlace} editing={editing} />}
      title={<PageTitle name={title} hint={`${open} ${open === 1 ? "task" : "tasks"}`} places={hasSide ? null : placeOptions(places, lookOf)} place={place} onPlace={setPlace} list={list} editing={editing} />}
      pane={pane}
    >
      <TaskAdd key={`add ${place}`} preset={preset} />
      {remindersOn && <ReminderHint items={all} />}
      <PageTools of="tasks" filter={filter} onFilter={setFilter} kind={kind} onKind={(kind) => tasksLook.set(tile, { kind })}>
        {kind === "board" && <Select aria-label="Columns" value={by} options={COLUMNS} onChange={(by) => tasksLook.set(tile, { by })} />}
      </PageTools>
      {kind === "board" && by === "status" ? (
        <StatusBoard items={whole} columns={columnsOf(whole, by, [], statuses)} preset={preset} {...shown} />
      ) : kind === "board" ? (
        <TaskBoard items={whole} columns={columnsOf(whole, by, list ? [list] : lists)} preset={preset} {...shown} />
      ) : kind === "matrix" ? (
        <TaskBoard items={whole} columns={matrixOf(whole)} isMatrix preset={preset} {...shown} />
      ) : kind === "calendar" ? (
        <TaskCalendar items={whole} preset={preset} span={span} onSpan={(span) => tasksLook.set(tile, { span })} {...shown} />
      ) : (
        <TaskGroups key={`list ${place}`} items={wanted} repeating={repeating} place={place} filtered={!!filter} shown={shown} />
      )}
    </TaskPage>
  );
}

function TaskGroups({ items, repeating, place, filtered, shown }: { items: TaskItem[]; repeating: TaskItem[]; place: string; filtered: boolean; shown: TaskShown }) {
  const { vault } = useWorkspace();
  const groups = useMemo(() => (place === DONE ? doneGroups(items, repeating, (i) => doneDays(vault.cachedRead(i.path) ?? "")) : groupsAt(items, place)), [items, repeating, place, vault]);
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

function Group({ title, items, again = [], shown, closed, isLate }: TaskGroup & { shown: TaskShown }) {
  const [open, setOpen] = useState(!closed);
  const { some, more } = useSome(items, 100);
  return (
    <section className={`task-group${isLate ? " is-late" : ""}`} aria-label={title}>
      <h2>
        <button aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={16} className={open ? "is-open" : ""} />
          {title} <span className="tree-item-flair">{items.length + again.length}</span>
        </button>
      </h2>
      {open && (
        <>
          <ul>
            {some.map((item) => (
              <TaskRow key={idOf(item.path, item.index)} item={item} {...shown} />
            ))}
            {again.map((item) => (
              <DoneAgainRow key={`again ${item.path}`} item={item} {...shown} />
            ))}
          </ul>
          {more}
        </>
      )}
    </section>
  );
}
