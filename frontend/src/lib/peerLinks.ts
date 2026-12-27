import { useEffect, useSyncExternalStore } from "react";
import { api, type PeerLink, type PeerSyncResult } from "@/lib/api";
import { syncPeer } from "@/lib/peerSync";

// The links with other servers, for the button in the ribbon. Only admins can see them.

interface State {
  links: PeerLink[];
  syncing: boolean;
}

let state: State = { links: [], syncing: false };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const refreshPeerLinks = async () => set({ links: (await api.admin.peers()).links });

/** The links, asked again when the app comes back into sight: a sync may have run in the meantime. */
export function usePeerLinks() {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && void refreshPeerLinks().catch(() => {});
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  return current;
}

export interface LinkOutcome {
  link: PeerLink;
  result?: PeerSyncResult;
  error?: string;
}

/** Syncs with every server that this one has a key for. One that fails does not hold up the others. */
export async function syncAllPeers(pause?: number): Promise<LinkOutcome[]> {
  if (state.syncing) return [];
  set({ syncing: true });
  try {
    await refreshPeerLinks();
    const outcomes: LinkOutcome[] = [];
    for (const link of state.links.filter((l) => l.direction === "outgoing")) {
      try {
        outcomes.push({ link, result: await syncPeer(link.id, undefined, pause) });
      } catch (error) {
        outcomes.push({ link, error: (error as Error).message });
      }
    }
    return outcomes;
  } finally {
    set({ syncing: false });
    void refreshPeerLinks().catch(() => {});
  }
}
