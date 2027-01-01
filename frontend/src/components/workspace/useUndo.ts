"use client";

// Changes with a button that takes them back.

import { lastUndo, offerUndo, withUndo } from "@/lib/vault/undo";
import { useWorkspace } from "./WorkspaceContext";

export function useUndo() {
  const ws = useWorkspace();
  const { vault } = ws;
  return {
    /** Changes a note. @param label What to say when it is done. */
    change: async (note: string, label: string, work: () => Promise<unknown>) => offerUndo(ws, label, await withUndo(ws, note, work)),
    /** After a file was moved or got another name. The links to it go along, both ways. */
    move: async (from: string, to: string, label: string, work: () => Promise<boolean>) => {
      if (!(await work())) return false;
      offerUndo(ws, label, async () => void (await ws.renameTo(to, from)));
      return true;
    },
    last: () => {
      const undo = lastUndo.get();
      return undo?.vault === vault.id ? undo : null;
    },
  };
}
