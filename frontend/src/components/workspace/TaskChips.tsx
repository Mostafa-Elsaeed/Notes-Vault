// What a task has, each with its icon. In the small fields for a new one, in the command prompt, and for what the AI suggests.

import { Bell, CalendarDays, CalendarSync, CircleDot, Clock, Flag, List, Repeat, Tag, X } from "@/components/ui/appIcons";
import type { ReactNode } from "react";
import { type CalendarProvider, PROVIDER_NAMES } from "@/lib/api";
import { showTime } from "@/lib/clock";
import { dayLabel } from "@/lib/days";
import { PRIORITIES } from "@/lib/tasks/board";
import { isHabitList, listName } from "@/lib/tasks/lists";
import type { Quick } from "@/lib/tasks/quick";
import { repeatLabel } from "@/lib/tasks/repeat";
import { remindLabel } from "@/lib/tasks/suggest";
import type { Mark } from "@/lib/tasks/typedText";

export const ICONS: Record<Mark["kind"], ReactNode> = {
  day: <CalendarDays size={16} />,
  time: <Clock size={16} />,
  remind: <Bell size={16} />,
  repeat: <Repeat size={16} />,
  priority: <Flag size={16} />,
  status: <CircleDot size={16} />,
  list: <List size={16} />,
  tag: <Tag size={16} />,
};

export function Chip({ icon, className = "", children }: { icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <span className={`task-chip ${className}`}>
      {icon}
      {children}
    </span>
  );
}

/** A task that was made in a connected account: it is shown here, and changed only there. */
export function FromAccount({ provider }: { provider: CalendarProvider }) {
  const name = PROVIDER_NAMES[provider];
  return (
    <span className="task-chip is-from-account" title={`Made in ${name} — change it there`}>
      <CalendarSync size={12} aria-hidden="true" />
      {name}
    </span>
  );
}

interface TaskChipsProps extends Pick<Quick, "due" | "time" | "remind" | "repeat" | "priority" | "list"> {
  isNewList?: boolean;
  tags: string[];
  /** What was written itself, and can be taken out. */
  written?: (kind: Mark["kind"]) => boolean;
  onRemove?: (...kinds: Mark["kind"][]) => void;
}

/** What was understood of a task. */
export function TaskChips({ due, time, remind, repeat, priority, list, isNewList, tags, written, onRemove }: TaskChipsProps) {
  const cross = (label: string, title: string, ...kinds: Mark["kind"][]) => onRemove && written?.(kinds[0]) && <Cross label={label} title={title} onClick={() => onRemove(...kinds)} />;
  return (
    <>
      {due && (
        <Chip icon={<CalendarDays size={14} />} className="is-set">
          {dayLabel(due)}
          {cross("This is not a date", "Remove the date", "day", "time")}
        </Chip>
      )}
      {time && (
        <Chip icon={<Clock size={14} />} className="is-set">
          {showTime(time)}
          {cross("Remove the time", "Remove the time", "time")}
        </Chip>
      )}
      {due && remind !== null && (
        <Chip icon={<Bell size={14} />} className="is-set">
          {remindLabel(remind, !!time)}
          {cross("Remove the reminder", "Remove the reminder", "remind")}
        </Chip>
      )}
      {repeat && (
        <Chip icon={<Repeat size={14} />} className="is-set">
          {repeatLabel(repeat)}
          {cross("Do not repeat", "Do not repeat", "repeat")}
        </Chip>
      )}
      {priority && (
        <Chip icon={<Flag size={14} />} className={`is-set is-${priority}`}>
          {PRIORITIES.find((p) => p.value === priority)!.label}
          {cross("Remove the priority", "Remove the priority", "priority")}
        </Chip>
      )}
      {list && (
        <Chip icon={<List size={14} />} className="is-set">
          {listName(list)}
          {isNewList && (isHabitList(list) ? " (new routine)" : " (new list)")}
          {cross("Remove the list", "Remove the list", "list")}
        </Chip>
      )}
      {tags.map((tag, i) => (
        <Chip key={i} icon={<Tag size={14} />} className="is-set">
          {tag}
        </Chip>
      ))}
    </>
  );
}

function Cross({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" className="clickable-icon" aria-label={label} title={title} onClick={onClick}>
      <X size={12} />
    </button>
  );
}
