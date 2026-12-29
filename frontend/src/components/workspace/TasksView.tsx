"use client";

// All tasks of the vault on one page: as a list by day, as a board, or on the days of a month.

import { CalendarDays, ChevronRight, Columns3, Files, Inbox, Layers, List, ListPlus, Maximize2, Minimize2, Rows3, SquareKanban } from "lucide-react";
import { useMemo, useState } from "react";
import { type Option, Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import type { BoardBy, Preset } from "@/lib/tasks/board";
import { setTasksLook, type TasksKind, useTasksLook } from "@/lib/tasks/look";
import { allTasks, groupTasks, idOf, INBOX, listNames, listPath, type TaskItem, wholeTasks } from "@/lib/tasks/vault";
import { key, stem, validateName } from "@/lib/vault/paths";
import { useVaultSnapshot } from "./hooks";
import { ReminderHint } from "./Reminders";
import { TaskAdd } from "./TaskAdd";
import { TaskBoard } from "./TaskBoard";
import { TaskCalendar } from "./TaskCalendar";
import { askForTask } from "./TaskDialogs";
import { TaskRow, type TaskShown } from "./TaskParts";
import { useTemplateFolder } from "./TemplateDialogs";
import { useTaskActions } from "./useTaskActions";
import { useWorkspace } from "./WorkspaceContext";

/** Not names of lists: those cannot have a slash at the start. */
const ALL = "/all";
const LISTS = "/lists";

const KINDS: { id: TasksKind; name: string; icon: React.ReactNode }[] = [
  { id: "list", name: "List", icon: <Rows3 size={16} /> },
  { id: "board", name: "Board", icon: <SquareKanban size={16} /> },
  { id: "calendar", name: "Calendar", icon: <CalendarDays size={16} /> },
];
const COLUMNS: Option<BoardBy>[] = [
  { value: "status", label: "Status", icon: <Columns3 size={16} /> },
  { value: "priority", label: "Priority", icon: <Columns3 size={16} /> },
  { value: "list", label: "List", icon: <Columns3 size={16} /> },
];

export function TasksView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [show, setShow] = useState(ALL);
  const [filter, setFilter] = useState("");
  /** Over everything else in the window. */
  const [full, setFull] = useState(false);
  const { kind, by } = useTasksLook();
  const actions = useTaskActions();
  const remindersOn = useFeature("reminders");

  const templates = useTemplateFolder(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const [items, lists] = useMemo(() => [allTasks(vault, templates), listNames(vault)], [vault, templates, snapshot]);
  const list = lists.includes(show) ? show : null;
  const wanted = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((i) => {
      if (list ? key(i.list ?? "") !== key(list) : show === LISTS && i.list === null) return false;
      const text = `${i.task.body} ${stem(i.path)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [items, list, show, filter]);
  const { whole, parts } = useMemo(() => wholeTasks(wanted), [wanted]);

  const options = useMemo(() => {
    const open = items.filter((i) => !i.done);
    const inLists = open.filter((i) => i.list !== null);
    const count = (name: string) => inLists.filter((i) => key(i.list!) === key(name)).length;
    return [
      { value: ALL, label: "All notes", icon: <Files size={16} />, hint: open.length },
      { value: LISTS, label: "All lists", icon: <Layers size={16} />, hint: inLists.length },
      ...lists.map((name) => ({ value: name, label: name, icon: name === INBOX ? <Inbox size={16} /> : <List size={16} />, hint: count(name) })),
    ];
  }, [items, lists]);

  const newList = async () => {
    const name = (await ws.askText("New list", "", "Lists are notes in the folder Tasks."))?.trim();
    if (!name) return;
    const problem = validateName(name);
    if (problem) return ws.notice(problem);
    try {
      const path = listPath(name);
      if (!lists.some((l) => key(l) === key(name))) await vault.create(path, "");
      setShow(name);
    } catch (error) {
      ws.notice((error as Error).message);
    }
  };

  const shown: TaskShown = { actions, parts, onFilter: setFilter, inOneNote: !!list };
  const preset: Preset = list ? { list } : {};
  const onAdd = (more: Preset) => askForTask({ ...preset, ...more });
  return (
    <div className={`tasks-view is-${kind}${full ? " is-full" : ""}`} data-scroll="y" onKeyDown={(e) => e.key === "Escape" && setFull(false)}>
      <div className="tasks-page">
        <TaskAdd key={list ?? ""} preset={preset} />
        {remindersOn && <ReminderHint items={items} />}
        <div className="tasks-bar" role="toolbar" aria-label="View">
          <div className="tasks-kinds">
            {KINDS.map(({ id, name, icon }) => (
              <button key={id} aria-pressed={kind === id} title={name} aria-label={name} onClick={() => setTasksLook({ kind: id })}>
                {icon}
                <span>{name}</span>
              </button>
            ))}
          </div>
          <Select className="tasks-show" aria-label="Show" value={list ?? (show === LISTS ? LISTS : ALL)} options={options} onChange={setShow} />
          {kind === "board" && <Select aria-label="Columns" value={by} options={COLUMNS} onChange={(value) => setTasksLook({ by: value })} />}
          <input type="search" aria-label="Filter tasks" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="clickable-icon" aria-label="New list" title="New list" onClick={() => void newList()}>
            <ListPlus size={18} />
          </button>
          <button className="clickable-icon tasks-full" aria-pressed={full} aria-label="Full screen" title={full ? "Leave full screen (Escape)" : "Full screen"} onClick={() => setFull((f) => !f)}>
            {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
        {kind === "board" ? (
          <TaskBoard items={whole} by={by} lists={list ? [list] : lists} onAdd={onAdd} {...shown} />
        ) : kind === "calendar" ? (
          <TaskCalendar items={whole} onAdd={onAdd} {...shown} />
        ) : (
          <TaskGroups items={wanted} filtered={!!filter} shown={shown} />
        )}
      </div>
    </div>
  );
}

function TaskGroups({ items, filtered, shown }: { items: TaskItem[]; filtered: boolean; shown: TaskShown }) {
  const today = isoDay(new Date());
  const groups = useMemo(() => groupTasks(items, today), [items, today]);
  const empty = !groups.late.length && !groups.today.length && !groups.upcoming.length && !groups.undated.length;
  return (
    <>
      {empty && <p className="tasks-empty">{filtered ? "No open task has these words." : "Nothing to do here. Write a task above."}</p>}
      <Group title="Late" items={groups.late} shown={shown} isLate />
      <Group title="Today" items={groups.today} shown={shown} />
      <Group title="Upcoming" items={groups.upcoming} shown={shown} />
      <Group title="No day" items={groups.undated} shown={shown} />
      <Group title="Done" items={groups.done} shown={shown} closed />
    </>
  );
}

function Group({ title, items, shown, closed, isLate }: { title: string; items: TaskItem[]; shown: TaskShown; closed?: boolean; isLate?: boolean }) {
  const [open, setOpen] = useState(!closed);
  const { some, more } = useSome(items, 100);
  if (!items.length) return null;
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
