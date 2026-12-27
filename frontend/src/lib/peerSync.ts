import { api, ApiError, type LocalChanges, type PeerFlow, type PeerLink, type PeerSyncResult, type PeerSyncStatus } from "@/lib/api";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a sync on the server and waits for it, however long it takes. A lost connection in between does not matter. */
export async function syncPeer(id: string, progress?: (status: PeerSyncStatus) => void, pause = 1000, revert = false): Promise<PeerSyncResult> {
  let status = await (revert ? api.admin.revertPeer(id) : api.admin.startPeerSync(id));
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

export const countChanges = (changes: LocalChanges | null) => (changes ? changes.added + changes.changed + changes.deleted : 0);

/** "2 added, 1 deleted" */
export const changesText = ({ added, changed, deleted }: LocalChanges) =>
  [added && `${added} added`, changed && `${changed} changed`, deleted && `${deleted} deleted`].filter(Boolean).join(", ");

/** What an admin should know before the direction changes. */
export function flowWarning(link: Pick<PeerLink, "flow" | "localChanges">, to: PeerFlow, server: string): string {
  if (to === "receive")
    return `This server becomes a copy of ${server}. Changes made here are not sent any more, and notes deleted on ${server} are kept here for 30 days.`;
  if (to === "send")
    return `${server} becomes a copy of this server. Changes made there do not come here any more, and notes deleted here are kept there for 30 days.`;
  if (link.flow === "send") return `Changes that were made on ${server} in the meantime come to this server, and deletions too.`;
  const changes = countChanges(link.localChanges) ? ` (${changesText(link.localChanges!)})` : "";
  return `Changes that were made on this server in the meantime${changes} go to ${server}, and deletions too. Revert them first if you do not want that.`;
}
