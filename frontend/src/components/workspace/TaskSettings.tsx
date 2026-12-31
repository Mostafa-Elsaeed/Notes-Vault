"use client";

// The folders for tasks and habits in the settings, and what keeps its files the same as the tasks.

import { useEffect, useRef, useState } from "react";
import { keepPrayerTimes } from "@/lib/prayers/habits";
import { ListKeeper } from "@/lib/tasks/keeper";
import { isOn, type OwnPart, turnOwn, useFeature, useOwnPart } from "@/lib/features";
import { OWN_FOLDERS } from "@/lib/ownFolders";
import type { TaskFolders } from "@/lib/tasks/settings";
import { key, validateName } from "@/lib/vault/paths";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { OwnFeature } from "./OwnFeature";
import { PrayerSettings } from "./PrayerSettings";
import { Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const WAIT_MS = 1500;
/** Prayers have other times on the next day, also when Quanta stays open. */
const AGAIN_MS = 30 * 60 * 1000;

/** Works while the vault is open, on every device: each writes only what is not right yet. */
export function TaskKeeper() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const folders = useTaskFolders(vault);
  const keeper = useRef<{ of: string; keeper: ListKeeper } | null>(null);
  useEffect(() => {
    if (!vault.loaded) return;
    const keep = () => {
      const where = { vault: ws.vault, saves: ws.saves };
      const of = `${vault.id}\n${folders.tasks}\n${folders.habits}`;
      if (keeper.current?.of !== of) keeper.current = { of, keeper: new ListKeeper(where) };
      // Tried again with the next change.
      keeper.current.keeper
        .run()
        .then(() => (isOn("prayers") ? keepPrayerTimes(where) : undefined))
        .catch((error) => console.warn("The lists could not be written yet", error));
    };
    const timer = setTimeout(keep, WAIT_MS);
    const again = setInterval(keep, AGAIN_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(again);
    };
  }, [vault, ws.vault, ws.saves, folders, snapshot]);
  return null;
}

interface FolderFieldProps {
  of: keyof TaskFolders;
  name: string;
  description: string;
}
function FolderField({ of, name, description }: FolderFieldProps) {
  const ws = useWorkspace();
  const { vault } = ws;
  const folders = useTaskFolders(vault);
  const folder = folders[of];
  const other = of === "tasks" ? "habits" : "tasks";
  const what = of === "tasks" ? "Tasks" : "Habits";
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wanted = (typed ?? folder).trim().replace(/^\/+|\/+$/g, "");
  const isNew = !!wanted && wanted !== folder;

  const save = async () => {
    const problem = wanted.split("/").map(validateName).find(Boolean);
    if (problem) return ws.notice(problem);
    if (key(wanted) === key(folders[other])) return ws.notice(`"${wanted}" is the folder for ${other}. Each needs its own.`);
    if (vault.lockOf(wanted) !== null) return ws.notice(`"${wanted}" is a locked folder, where the lists cannot show anything.`);
    setBusy(true);
    try {
      await ws.saves.flush();
      const moves = vault.exists(folder);
      const isTaken = vault.exists(wanted) && key(wanted) !== key(folder);
      const isMoved = moves && !isTaken;
      if (isMoved && !(await ws.renameTo(folder, wanted))) return;
      // Moving it has changed the settings already.
      if (!isMoved) await OWN_FOLDERS.find((f) => f.id === of)!.write(vault, wanted);
      setTyped(null);
      ws.notice(moves && isTaken ? `${what} are in "${wanted}" now. Those in "${folder}" stay there as notes.` : `${what} are in "${wanted}" now.`);
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Setting name={name} description={description}>
      <form
        className="task-folder"
        onSubmit={(e) => {
          e.preventDefault();
          if (isNew && !busy) void save();
        }}
      >
        <input type="text" dir="auto" aria-label={name} value={typed ?? folder} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="mod-cta" disabled={!isNew || busy}>
          Save
        </button>
      </form>
    </Setting>
  );
}

const SYMBOLS = {
  taskSymbols: { of: "tasks", signs: "@ ^ * ! % ~" },
  habitSymbols: { of: "habits", signs: "@ ^ * ~" },
} satisfies Record<OwnPart, object>;

function SymbolSwitch({ id }: { id: OwnPart }) {
  const { of, signs } = SYMBOLS[id];
  return (
    <Setting
      name="Symbols while typing"
      description={`${signs} and words such as "tomorrow" fill in the rest in the field for new ${of}. When off, they are only text there, and you choose with the buttons. The command prompt and your notes still understand them. Only for you, on all your devices.`}
    >
      <Toggle label="Symbols while typing" value={useOwnPart(id)} onChange={(on) => turnOwn(id, on)} />
    </Setting>
  );
}

export function TaskSettings() {
  return (
    <OwnFeature id="tasks" title="Tasks" description="The page with your tasks, its button at the side, and reminders of tasks. When off, they are hidden there and do not remind you, and stay in your notes.">
      <FolderField
        of="tasks"
        name="Folder for tasks"
        description="Each list is a file in it, with a line for each task. Beside it is a folder with the same name, where each task is a note with its details. Another name moves the folder with all that is in it."
      />
      <SymbolSwitch id="taskSymbols" />
    </OwnFeature>
  );
}

export function HabitSettings() {
  const prayersOn = useFeature("prayers");
  return (
    <OwnFeature id="habits" title="Habits" description="The page with your habits, its button at the side, their reminders, and prayer times. When off, they are hidden there and do not remind you, and stay in your notes with their days.">
      <FolderField of="habits" name="Folder for habits" description="Your routines are kept in it: a file for each one, and a folder with a note for each of its habits. A habit in no routine is in the folder Inbox. Another name moves it." />
      <SymbolSwitch id="habitSymbols" />
      {prayersOn && <PrayerSettings />}
    </OwnFeature>
  );
}
