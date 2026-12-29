"use client";

// What a task has beside its text. In the window of a task, and beside the list.

import { CircleCheck, RotateCcw } from "lucide-react";
import { type Option, Select } from "@/components/ui/Select";
import { PRIORITIES, priorityOf, STATUSES } from "@/lib/tasks/board";
import { AT_ITS_TIME, isWholeDays, understandEarly } from "@/lib/tasks/early";
import { type Task, withDue } from "@/lib/tasks/format";
import type { Status } from "@/lib/tasks/lines";
import { firstDay, readRepeat, repeatLabel } from "@/lib/tasks/repeat";
import { REMINDERS, remindLabel, REPEATS } from "@/lib/tasks/suggest";
import type { TaskItem } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { useLists } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

/** The place of a task that is in no list. No list can have this name. */
export const HERE = "/";

const ANOTHER = "another";

function reminderOptions({ due, time, remind }: Task): Option<string>[] {
  const none = { value: "none", label: "None" };
  if (!due) return [none];
  const all = [...new Set([...REMINDERS, ...(remind === null ? [] : [remind])])];
  // A task with a time always has one. Hours before a morning make no sense.
  const choices = all.filter((r) => time || isWholeDays(r) || r === remind).map((r) => ({ value: r, label: remindLabel(r, !!time) }));
  return [...(time ? [] : [none]), ...choices, { value: ANOTHER, label: "Another…" }];
}

const repeatOptions = (repeat: string | null): Option<string>[] => [
  { value: "none", label: "Never" },
  ...[...new Set([...REPEATS, ...(repeat ? [repeat] : [])])].map((r) => ({ value: r, label: repeatLabel(r) })),
  { value: ANOTHER, label: "Another…" },
];

interface TaskFieldsProps {
  item: TaskItem;
  task: Task;
  status: Status;
  list: string;
  onTask: (change: Partial<Task>) => void;
  onStatus: (status: Status) => void;
  onList: (list: string) => void;
}

export function TaskFields({ item, task, status, list, onTask, onStatus, onList }: TaskFieldsProps) {
  const lists = useLists();
  const { askText, notice } = useWorkspace();
  const chooseReminder = async (value: string) => {
    if (value !== ANOTHER) return onTask({ remind: value === "none" || (value === AT_ITS_TIME && task.time) ? null : value });
    const text = await askText("Reminder", task.remind ?? "", "How long before? Such as 45m, 1h10m, 1d2h30m or 1y3mo2d.");
    if (!text?.trim()) return;
    const remind = understandEarly(text);
    if (remind) onTask({ remind });
    else notice(`"${text}" is not a length of time. Write it like 1h10m or 2d.`);
  };
  const setRepeat = (repeat: string | null) => onTask({ ...(repeat && !task.due && withDue(task, firstDay(repeat, task.time, new Date()))), repeat });
  const chooseRepeat = async (value: string) => {
    if (value !== ANOTHER) return setRepeat(value === "none" ? null : value);
    const text = await askText("Repeat", task.repeat ?? "every ", "How often? Such as every 2 weeks, every monday, every month on the 5th, or every 3 days when done.");
    if (!text?.trim()) return;
    const repeat = readRepeat(text);
    if (repeat) setRepeat(repeat);
    else notice(`"${text}" is not understood. Write it like every 2 weeks, or every monday and friday.`);
  };
  return (
    <div className="task-edit-fields">
      <div>
        Status
        <Select aria-label="Status" value={status} options={STATUSES} onChange={onStatus} />
      </div>
      <label>
        Day
        <input type="date" value={task.due ?? ""} onChange={(e) => onTask(withDue(task, e.target.value || null))} />
      </label>
      <label>
        Time
        <input type="time" value={task.time ?? ""} disabled={!task.due} onChange={(e) => onTask({ time: e.target.value || null })} />
      </label>
      <div>
        Reminder
        <Select
          aria-label="Reminder"
          value={task.due ? (task.remind ?? (task.time ? AT_ITS_TIME : "none")) : "none"}
          options={reminderOptions(task)}
          onChange={(value) => void chooseReminder(value)}
        />
      </div>
      <div>
        Repeat
        <Select aria-label="Repeat" value={task.repeat ?? "none"} options={repeatOptions(task.repeat)} onChange={(value) => void chooseRepeat(value)} />
      </div>
      <div>
        Priority
        <Select aria-label="Priority" value={task.priority ?? "none"} options={PRIORITIES} onChange={(p) => onTask({ priority: priorityOf(p) })} />
      </div>
      <div>
        List
        <Select
          aria-label="List"
          value={list}
          options={[...(item.list === null ? [{ value: HERE, label: stem(item.path), note: "The note it is in" }] : []), ...lists.map((l) => ({ value: l, label: l }))]}
          onChange={onList}
        />
      </div>
    </div>
  );
}

export function DoneButton({ status, onStatus }: { status: Status; onStatus: (status: Status) => void }) {
  const isDone = status === "done";
  return (
    <button onClick={() => onStatus(isDone ? "todo" : "done")}>
      {isDone ? <RotateCcw size={16} /> : <CircleCheck size={16} />} {isDone ? "Open again" : "Mark complete"}
    </button>
  );
}
