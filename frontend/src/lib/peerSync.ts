import { api, ApiError, type PeerLink, type PeerSyncResult, type PeerSyncStatus } from "@/lib/api";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a sync on the server and waits for it, however long it takes. A lost connection in between does not matter. */
export async function syncPeer(id: string, progress?: (status: PeerSyncStatus) => void, pause = 1000): Promise<PeerSyncResult> {
  let status = await api.admin.startPeerSync(id);
  let lost = 0;
  while (status.running) {
    progress?.(status);
    await wait(pause);
    try {
      status = await api.admin.peerSyncStatus(id);
      lost = 0;
    } catch (error) {
      const passing = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!passing || ++lost > 20) throw error;
    }
  }
  if (!status.result) throw new Error(status.error ?? "The sync failed.");
  return status.result;
}

/** Servers that nobody named are all called Quanta: then the address says more. */
export function serverLabel(link: Pick<PeerLink, "name" | "url">) {
  if (link.name !== "Quanta" || !link.url) return link.name;
  try {
    return new URL(link.url).host;
  } catch {
    return link.name;
  }
}

/** What to tell about accounts that became one. */
export const accountsText = (accounts: string[], server: string) =>
  accounts.length === 0
    ? null
    : `${accounts.join(", ")}: the accounts on both servers are one now. From now on, sign in with the password from ${server}.`;
