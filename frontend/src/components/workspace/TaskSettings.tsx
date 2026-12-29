"use client";

// The folder for tasks in the settings, and what keeps its files the same as the tasks.

import { useEffect, useRef, useState } from "react";
import { ListKeeper } from "@/lib/tasks/keeper";
import { changeTaskSettings } from "@/lib/tasks/settings";
import { key, validateName } from "@/lib/vault/paths";
import { useTasksFolder, useVaultSnapshot } from "./hooks";
import { Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const WAIT_MS = 1500;

/** Works while the vault is open, on every device: each writes only what is not right yet. */
export function TaskKeeper() {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const folder = useTasksFolder(vault);
  const keeper = useRef<{ of: string; keeper: ListKeeper } | null>(null);
  useEffect(() => {
    if (!vault.loaded) return;
    const timer = setTimeout(() => {
      const of = `${vault.id}\n${folder}`;
      if (keeper.current?.of !== of) keeper.current = { of, keeper: new ListKeeper({ vault: ws.vault, saves: ws.saves }) };
      // Tried again with the next change.
      keeper.current.keeper.run().catch((error) => console.warn("The lists could not be written yet", error));
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [vault, ws.vault, ws.saves, folder, snapshot]);
  return null;
}

export function TaskSettings() {
  const ws = useWorkspace();
  const { vault } = ws;
  const folder = useTasksFolder(vault);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wanted = (typed ?? folder).trim().replace(/^\/+|\/+$/g, "");
  const isNew = !!wanted && wanted !== folder;

  const save = async () => {
    const problem = wanted.split("/").map(validateName).find(Boolean);
    if (problem) return ws.notice(problem);
    if (vault.lockOf(wanted) !== null) return ws.notice(`"${wanted}" is a locked folder, where the list of tasks cannot show it.`);
    setBusy(true);
    try {
      await ws.saves.flush();
      const moves = vault.exists(folder);
      const isTaken = vault.exists(wanted) && key(wanted) !== key(folder);
      if (moves && !isTaken && !(await ws.renameTo(folder, wanted))) return;
      await changeTaskSettings(vault, (was) => ({ ...was, folder: wanted }));
      setTyped(null);
      ws.notice(moves && isTaken ? `Tasks are in "${wanted}" now. Those in "${folder}" stay there as notes.` : `Tasks are in "${wanted}" now.`);
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h2>Tasks</h2>
    <Setting name="Folder for tasks" description="Each list is a file in it, with a line for each task. Beside it is a folder with the same name, where each task is a note with its details. Another name moves the folder with all that is in it.">
      <form
        className="task-folder"
        onSubmit={(e) => {
          e.preventDefault();
          if (isNew && !busy) void save();
        }}
      >
        <input type="text" dir="auto" aria-label="Folder for tasks" value={typed ?? folder} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="mod-cta" disabled={!isNew || busy}>
          Save
        </button>
      </form>
    </Setting>
    </>
  );
}
