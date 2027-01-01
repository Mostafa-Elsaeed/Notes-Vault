"use client";

// One thing that an AI proposes, as it will be.

import { CalendarDays, CircleCheck, CirclePlus, FilePlus, FileText, Flame, FolderInput, Pencil, Trash2 } from "@/components/ui/appIcons";
import type { ReactNode } from "react";
import type { Kind } from "@/lib/agent/actions";
import type { Plan } from "@/lib/agent/plan";
import { DiffView } from "./DiffView";
import { TaskChips } from "./TaskChips";

const ICONS: Record<Kind, ReactNode> = {
  task: <CirclePlus size={16} />,
  habit: <Flame size={16} />,
  change: <Pencil size={16} />,
  done: <CircleCheck size={16} />,
  delete: <Trash2 size={16} />,
  note: <FilePlus size={16} />,
  append: <FileText size={16} />,
  today: <CalendarDays size={16} />,
  edit: <Pencil size={16} />,
  move: <FolderInput size={16} />,
};

/** @param children What can be done with it, or what became of it. */
export function ProposedAction({ kind, plan, reason, isOff, children }: { kind: Kind; plan: Plan; reason?: string | null; isOff?: boolean; children?: ReactNode }) {
  const { label, title, task, text, problem } = plan;
  const hasChips = task && (task.due || task.time || task.remind || task.repeat || task.priority || task.newList || task.tags.length > 0);
  return (
    <div className={`proposed${isOff ? " is-off" : ""}`}>
      <span className="proposed-icon">{ICONS[kind]}</span>
      <div className="proposed-body">
        <div className="proposed-label">{label}</div>
        {title && (
          <div className="proposed-title" dir="auto">
            {title}
          </div>
        )}
        {hasChips && (
          <div className="prompt-chips">
            <TaskChips {...task} list={task.newList} isNewList={!!task.newList} />
          </div>
        )}
        {text?.after && (
          <details open={text.before !== ""}>
            <summary>{text.before ? "What changes" : "Show the text"}</summary>
            <DiffView before={text.before} after={text.after} />
          </details>
        )}
        {reason && (
          <div className="proposed-label" dir="auto">
            {reason}
          </div>
        )}
        {problem && <div className="setting-error">{problem}</div>}
      </div>
      {children}
    </div>
  );
}
