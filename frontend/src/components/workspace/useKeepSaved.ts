import { useEffect } from "react";
import type { SaveQueue } from "@/lib/vault/SaveQueue";

/** Doesn't lose the last keystrokes when the tab is closed. */
export function useKeepSaved(saves: SaveQueue) {
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (saves.hasPending()) {
        void saves.flush();
        e.preventDefault();
      }
    };
    // A phone may end an app that is out of sight without asking.
    const hidden = () => document.visibilityState === "hidden" && saves.hasPending() && void saves.flush().catch(() => {});
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [saves]);
}
