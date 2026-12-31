"use client";

// What a task has beside its text. In the window of a task, and beside the list.

import { CircleCheck, RotateCcw } from "@/components/ui/appIcons";
import { DayField } from "@/components/ui/DayPicker";
import { type Option, Select } from "@/components/ui/Select";
import { TimeField } from "@/components/ui/TimePicker";
import { isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { PRIORITIES, priorityOf, statusesFor } from "@/lib/tasks/board";
import { againOf, AT_ITS_TIME, isWholeDays, understandEarly } from "@/lib/tasks/early";
import { type Task, withDue } from "@/lib/tasks/format";
import type { Status } from "@/lib/tasks/lines";
import { firstMoment, isByClock, MORNING } from "@/lib/tasks/repeat";
import { AGAIN, REMINDERS, remindLabel } from "@/lib/tasks/suggest";
import { habitList, INBOX, isHabitList, listLabel } from "@/lib/tasks/lists";
import { isWhole, type TaskItem } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { RepeatSelect } from "./RepeatSelect";
import { useLists } from "./useQuickAdd";
import { Dot } from "./Dot";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

/** The place of a task that is in no list. No list can have this name. */
export const HERE = "/";

const ANOTHER = "another";

function reminderOptions({ due, time, remind }: Task): Option<string>[] {
  const none = { value: "none", label: "None" };
  const again = AGAIN.map((length) => `every ${length}`);
  if (!due) return [none, ...again.map((r) => ({ value: r, label: remindLabel(r, false) }))];
  const all = [...new Set([...REMINDERS, ...again, ...(remind === null ? [] : [remind])])];
  // A task with a time always has one. Hours before a morning make no sense.
  const choices = all.filter((r) => time || isWholeDays(r) || againOf(r) || r === remind).map((r) => ({ value: r, label: remindLabel(r, !!time) }));
  return [...(time ? [] : [none]), ...choices, { value: ANOTHER, label: "Another…" }];
}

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
  const lists = useLists(isHabitList(list));
  const statuses = useStatuses();
  const habitsOn = useFeature("habits");
  /** It is done on days, and has no status. */
  const isHabitItem = isHabitList(list) && isWhole(item) && !!task.repeat;
  const canBeHabit = habitsOn && isWhole(item) && !!task.repeat && !isHabitList(list);
  const { askText, notice } = useWorkspace();
  /** Without a day, it begins now. */
  const setAgain = (remind: string) => {
    if (task.due) return onTask({ remind });
    const { due, time } = firstMoment(againOf(remind)!, null, new Date());
    onTask({ ...withDue(task, due), time, remind });
  };
  const chooseReminder = async (value: string) => {
    if (value !== ANOTHER && againOf(value)) return setAgain(value);
    if (value !== ANOTHER) return onTask({ remind: value === "none" || (value === AT_ITS_TIME && task.time) ? null : value });
    const text = await askText("Reminder", task.remind ?? "", "How long before? Such as 45m, 1h10m or 1d2h30m. Or how often, until it is done: every 20m.");
    if (!text?.trim()) return;
    const remind = understandEarly(text);
    if (againOf(remind)) setAgain(remind!);
    else if (remind) onTask({ remind });
    else notice(`"${text}" is not a length of time. Write it like 1h10m or 2d.`);
  };
  const setRepeat = (repeat: string | null) => {
    if (!repeat || (task.due && (task.time || !isByClock(repeat)))) return onTask({ repeat });
    const { due, time } = task.due && task.due !== isoDay(new Date()) ? { due: task.due, time: MORNING } : firstMoment(repeat, task.time, new Date());
    onTask({ ...withDue(task, due), time, repeat });
  };
  return (
    <div className="task-edit-fields">
      {!isHabitItem && (
        <div>
          Status
          <Select aria-label="Status" value={status} options={statusesFor(item, statuses).map(({ value, label, colour }) => ({ value, label, icon: <Dot colour={colour} /> }))} onChange={onStatus} />
        </div>
      )}
      <div>
        Day
        <DayField aria-label="Day" canClear value={task.due} onChange={(day) => onTask(withDue(task, day))} />
      </div>
      <div>
        Time
        <TimeField aria-label="Time" canClear value={task.time} disabled={!task.due} onChange={(time) => onTask({ time })} />
      </div>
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
        <RepeatSelect
          value={task.repeat}
          // Without a rule, it would be no habit any more.
          none={isHabitItem ? undefined : "Never"}
          onChange={setRepeat} />
      </div>
      <div>
        Priority
        <Select aria-label="Priority" value={task.priority ?? "none"} options={PRIORITIES} onChange={(p) => onTask({ priority: priorityOf(p) })} />
      </div>
      <div>
        {isHabitList(list) ? "Routine" : "List"}
        <Select
          aria-label={isHabitList(list) ? "Routine" : "List"}
          value={list}
          options={[...(item.list === null ? [{ value: HERE, label: stem(item.path), note: "The note it is in" }] : []), ...lists.map((l) => ({ value: l, label: listLabel(l) })), ...(canBeHabit ? [{ value: habitList(INBOX), label: "Habits", note: "Makes it a habit" }] : [])]}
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
