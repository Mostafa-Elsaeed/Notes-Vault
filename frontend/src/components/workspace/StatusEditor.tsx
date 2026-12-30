"use client";

// The columns of the board by status can be added, named, coloured, moved and removed.

import { ArrowLeft, ArrowRight, Pencil, Trash2 } from "@/components/ui/appIcons";
import { type MouseEvent, useState } from "react";
import type { MenuItem } from "./ui";
import type { Column } from "@/lib/tasks/board";
import { colourOf } from "@/lib/tasks/colours";
import { isOwnStatus, type Status, statusIn } from "@/lib/tasks/lines";
import { changeStatuses, dropStatus, lookOfStatus, moveStatus, problemWith, putStatus, type StatusLook, withUsed } from "@/lib/tasks/statuses";
import { replaceStatus, withStatus } from "@/lib/tasks/vault";
import { Dot } from "./Dot";
import { Colours, EditLine } from "./EditLine";
import { useCardDrag } from "./useCardDrag";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

/** @param columns Those of the board by status. */
export function useStatusEditor(columns: Column[]) {
  const ws = useWorkspace();
  const [editing, setEditing] = useState<{ status: Status | null }>();
  const used = columns.map((c) => c.id);
  const all = withUsed(useStatuses(), used);
  const run = (work: Promise<unknown>) => void work.catch((error: Error) => ws.notice(error.message));
  const move = (status: Status, place: Status) => run(changeStatuses(ws.vault, used, (was) => moveStatus(was, status, place)));
  const drag = useCardDrag((id, target) => id !== target && move(id, target));

  const save = async (before: Status | null, look: StatusLook) => {
    await changeStatuses(ws.vault, used, (was) => putStatus(was, look, before ?? undefined));
    if (before && before !== look.value) await replaceStatus(ws, before, look.value);
  };
  const remove = async ({ id, name }: Column) => {
    // Also those that a filter hides.
    const { length } = withStatus(ws.vault, id);
    const also = length ? ` ${length === 1 ? "Its task goes" : `Its ${length} tasks go`} to "To do".` : "";
    if (!(await ws.askConfirm("Delete status", `Delete the status "${name}"?${also}`, "Delete"))) return;
    // The tasks first: one that still has it would bring its column back.
    await replaceStatus(ws, id, "todo");
    await changeStatuses(ws.vault, [], (was) => dropStatus(was, id));
  };
  const menu = (column: Column, at: MouseEvent) => {
    const nr = columns.indexOf(column);
    const beside = (by: number, title: string, icon: React.ReactNode): MenuItem[] => (columns[nr + by] ? [{ title, icon, onClick: () => move(column.id, columns[nr + by].id) }] : []);
    const isOwn = isOwnStatus(column.id);
    ws.showMenu(
      at,
      [
        { title: isOwn ? "Name and colour" : "Colour", icon: <Pencil size={16} />, onClick: () => setEditing({ status: column.id }) },
        ...beside(-1, "Move left", <ArrowLeft size={16} />),
        ...beside(1, "Move right", <ArrowRight size={16} />),
        ...(isOwn ? [{ separator: true } as MenuItem, { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => run(remove(column)) }] : []),
      ],
      column.name,
    );
  };
  return {
    /** Null for a new one, undefined for none. */
    status: editing?.status,
    add: () => setEditing({ status: null }),
    menu,
    drag,
    editor: editing && (
      <StatusForm key={editing.status} status={editing.status} all={all} onSave={save} onClose={() => setEditing((e) => (e === editing ? undefined : e))} />
    ),
  };
}
export type StatusEditing = ReturnType<typeof useStatusEditor>;

interface StatusFormProps {
  /** Null for a new one. */
  status: Status | null;
  all: StatusLook[];
  onSave: (before: Status | null, look: StatusLook) => Promise<void>;
  onClose: () => void;
}

function StatusForm({ status, all, onSave, onClose }: StatusFormProps) {
  const [was] = useState(() => (status === null ? null : lookOfStatus(status, all)));
  const [name, setName] = useState(was?.label ?? "");
  const [picked, setPicked] = useState<StatusLook["colour"] | null>(null);
  // A new one has the colour of its name until one is chosen.
  const colour = picked ?? was?.colour ?? colourOf(name.trim(), {});
  const save = async () => {
    const isSame = name.trim() === (was?.label ?? "");
    if (isSame && (!was || colour === was.colour)) return null;
    const value = isSame ? status : statusIn(name);
    const wrong = isSame ? null : problemWith(name, all, status ?? undefined);
    if (wrong || !value) return wrong ?? "Write a name.";
    await onSave(status, { value, label: value, colour });
    return null;
  };
  return (
    <EditLine
      label={was ? `Change ${was.label}` : "New status"}
      of="status"
      name={name}
      fixed={status !== null && !isOwnStatus(status)}
      onName={setName}
      look={{ name: "Colour", title: "Choose a colour", mark: <Dot colour={colour} /> }}
      startsOpen
      onSave={save}
      onClose={onClose}
    >
      <Colours colour={colour} onColour={setPicked} />
    </EditLine>
  );
}
