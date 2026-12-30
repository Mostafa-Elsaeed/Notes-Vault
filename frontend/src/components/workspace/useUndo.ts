"use client";

// Says what was done, with a button that takes it back.

import { deleteWithUndo, lastUndo, withUndo } from "@/lib/vault/undo";
import { useWorkspace } from "./WorkspaceContext";

export function useUndo() {
  const ws = useWorkspace();
  const { vault } = ws;

  const offer = (label: string, back: (() => Promise<void>) | null) => {
    if (!back) return;
    const undo = {
      label,
      vault: vault.id,
      run: async () => {
        // Once is enough, also when the button is pressed again.
        if (lastUndo.get() === undo) lastUndo.set(null);
        try {
          await back();
          ws.notice("Undone.");
        } catch (error) {
          ws.notice((error as Error).message);
        }
      },
    };
    lastUndo.set(undo);
    ws.notice(label, { label: "Undo", run: () => void undo.run() });
  };

  return {
    /** Changes a note. @param label What to say when it is done. */
    change: async (note: string, label: string, work: () => Promise<unknown>) => offer(label, await withUndo(ws, note, work)),
    /** @returns Whether the file is gone. */
    remove: async (path: string, label: string) => {
      const back = await deleteWithUndo(ws, path, () => ws.deleteEntries([path], true));
      offer(label, back);
      return back !== null;
    },
    /** After a file was moved or got another name. The links to it go along, both ways. */
    move: async (from: string, to: string, label: string, work: () => Promise<boolean>) => {
      if (!(await work())) return false;
      offer(label, async () => void (await ws.renameTo(to, from)));
      return true;
    },
    last: () => {
      const undo = lastUndo.get();
      return undo?.vault === vault.id ? undo : null;
    },
  };
}
