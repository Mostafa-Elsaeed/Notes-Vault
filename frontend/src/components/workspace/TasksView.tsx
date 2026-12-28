"use client";

// All tasks of the vault on one page: what is late, for today, for later, and without a day.

import { CalendarDays, ChevronRight, FileText, Flag, ListPlus, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Select } from "@/components/ui/Select";
import { useSome } from "@/components/ui/useSome";
import { addDays, dayLabel, isoDay } from "@/lib/days";
import { withDue } from "@/lib/tasks/format";
import { allTasks, changeTask, groupTasks, idOf, INBOX, isList, listNames, listPath, setDone, type TaskItem } from "@/lib/tasks/vault";
import { key, stem, validateName } from "@/lib/vault/paths";
import { useVaultSnapshot } from "./hooks";
import { Chip, deleteTask, editTask, openTask, PRIORITIES, QuickAdd } from "./TaskDialogs";
import { useTemplateFolder } from "./TemplateDialogs";
import type { MenuItem } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

/** Not names of lists: those cannot have a slash at the start. */
const ALL = "/all";
const LISTS = "/lists";

export function TasksView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [show, setShow] = useState(ALL);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const now = new Date();
  const today = isoDay(now);

  const templates = useTemplateFolder(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const [items, lists] = useMemo(() => [allTasks(vault, templates), listNames(vault)], [vault, templates, snapshot]);
  const list = lists.includes(show) ? show : null;
  const groups = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const wanted = (i: TaskItem) => {
      if (list ? key(i.path) !== key(listPath(list)) : show === LISTS && !isList(i.path)) return false;
      const text = `${i.task.body} ${stem(i.path)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
    return groupTasks(items.filter(wanted), today);
  }, [items, list, show, filter, today]);

  /** One change of a task at a time: the next one has to start from its new text. */
  const run = async (item: TaskItem, work: () => Promise<unknown>) => {
    const id = idOf(item.path, item.index);
    if (busy.has(id)) return;
    setBusy((b) => new Set(b).add(id));
    try {
      await work();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(id);
        return next;
      });
    }
  };

  const menu = (item: TaskItem, at: React.MouseEvent) => {
    at.preventDefault();
    const day = (title: string, due: string | null): MenuItem => ({
      title,
      icon: <CalendarDays size={16} />,
      onClick: () => void run(item, () => changeTask(ws, item, (t) => withDue(t, due))),
    });
    ws.showMenu(
      at,
      [
        { title: "Change…", icon: <Pencil size={16} />, onClick: () => editTask(item) },
        { title: "Open note", icon: <FileText size={16} />, onClick: () => openTask(ws, item) },
        { separator: true },
        day("Today", today),
        day("Tomorrow", isoDay(addDays(now, 1))),
        day("Next week", isoDay(addDays(now, 7))),
        ...(item.task.due ? [day("No day", null)] : []),
        { separator: true },
        ...PRIORITIES.filter((p) => p.value !== (item.task.priority ?? "none")).map(({ value, label }) => ({
          title: value === "none" ? "No priority" : `${label} priority`,
          icon: <Flag size={16} className={`task-flag is-${value}`} />,
          onClick: () => void run(item, () => changeTask(ws, item, (t) => ({ ...t, priority: value === "none" ? null : value }))),
        })),
        { separator: true },
        { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void deleteTask(ws, item, (work) => run(item, work)) },
      ],
      item.title,
    );
  };

  const row = (item: TaskItem): ReactNode => {
    const id = idOf(item.path, item.index);
    const { due, time, priority } = item.task;
    const parts = groups.parts.get(id) ?? [];
    return (
      <li key={id}>
        <div className={`task-row${item.done ? " is-done" : ""}`} onContextMenu={(e) => menu(item, e)}>
          <input
            type="checkbox"
            className="task-list-item-checkbox"
            aria-label={`Done: ${item.title}`}
            checked={item.done}
            disabled={busy.has(id)}
            onChange={() => void run(item, () => setDone(ws, item, !item.done))}
          />
          <button className="task-title" dir="auto" onClick={() => editTask(item)}>
            {item.title}
          </button>
          <span className="task-marks">
            {priority && !item.done && <Flag size={14} className={`task-flag is-${priority}`} role="img" aria-label={`${priority} priority`} />}
            {due && (
              <Chip className={!item.done && due < today ? "is-late" : ""}>
                {dayLabel(due)}
                {time && ` ${time}`}
              </Chip>
            )}
            {[...new Set(item.tags)].map((tag) => (
              <button key={tag} className="task-chip" onClick={() => setFilter(`#${tag}`)}>
                #{tag}
              </button>
            ))}
            {!list && item.parent === null && (
              <button className="task-from" title={`Open ${item.path}`} onClick={(e) => openTask(ws, item, e.ctrlKey || e.metaKey)}>
                {stem(item.path)}
              </button>
            )}
          </span>
          <button className="clickable-icon" aria-label={`More for ${item.title}`} onClick={(e) => menu(item, e)}>
            <MoreVertical size={16} />
          </button>
        </div>
        {parts.length > 0 && <ul>{parts.map(row)}</ul>}
      </li>
    );
  };

  const newList = async () => {
    const name = (await ws.askText("New list", "", "Lists are notes in the folder Tasks."))?.trim();
    if (!name) return;
    const problem = validateName(name);
    if (problem) return ws.notice(problem);
    try {
      const path = listPath(name);
      if (!vault.exists(path)) await vault.create(path, "");
      setShow(name);
    } catch (error) {
      ws.notice((error as Error).message);
    }
  };

  const empty = !groups.late.length && !groups.today.length && !groups.upcoming.length && !groups.undated.length;
  return (
    <div className="tasks-view" data-scroll="y">
      <div className="tasks-page">
        <QuickAdd key={list ?? ""} list={list ?? INBOX} />
        <div className="tasks-bar">
          <Select
            aria-label="Show"
            value={list ?? (show === LISTS ? LISTS : ALL)}
            options={[{ value: ALL, label: "All notes" }, { value: LISTS, label: "All lists" }, ...lists.map((l) => ({ value: l, label: l }))]}
            onChange={setShow}
          />
          <input type="search" aria-label="Filter tasks" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="clickable-icon" aria-label="New list" title="New list" onClick={() => void newList()}>
            <ListPlus size={18} />
          </button>
        </div>
        {empty && <p className="tasks-empty">{filter ? "No open task has these words." : "Nothing to do here. Write a task above."}</p>}
        <Group title="Late" items={groups.late} row={row} isLate />
        <Group title="Today" items={groups.today} row={row} />
        <Group title="Upcoming" items={groups.upcoming} row={row} />
        <Group title="No day" items={groups.undated} row={row} />
        <Group title="Done" items={groups.done} row={row} closed />
      </div>
    </div>
  );
}

function Group({ title, items, row, closed, isLate }: { title: string; items: TaskItem[]; row: (item: TaskItem) => ReactNode; closed?: boolean; isLate?: boolean }) {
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
          <ul>{some.map(row)}</ul>
          {more}
        </>
      )}
    </section>
  );
}
