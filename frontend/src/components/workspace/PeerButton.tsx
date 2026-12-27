"use client";

// Left ribbon button: syncs with the linked servers now, instead of waiting for the next scheduled sync.

import { RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { isOn } from "@/lib/features";
import { refreshPeerLinks, syncAllPeers, usePeerLinks } from "@/lib/peerLinks";
import { accountsText, serverLabel } from "@/lib/peerSync";
import { formatAgo } from "./AdminSettings";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

export async function runPeerSync(ws: Workspace) {
  try {
    await refreshPeerLinks();
    await ws.saves.flush();
    const outcomes = await syncAllPeers();
    if (outcomes.length === 0) return ws.notice("The other server starts the sync. Press its sync button there, or link a server in the settings.");
    let received = 0;
    for (const { link, result, error } of outcomes) {
      const name = serverLabel(link);
      if (!result) {
        ws.notice(`Sync with ${name} failed: ${error}`);
        continue;
      }
      received += result.received + result.conflicts;
      ws.notice(`${name}: ${result.message}`);
      const accounts = accountsText(result.accounts, name);
      for (const text of [...(accounts ? [accounts] : []), ...result.warnings.slice(0, 3)]) ws.notice(text);
    }
    if (received === 0) return;
    // Open notes follow by themselves with live updates; the list of vaults does not.
    const names = (list: { id: string; name: string }[]) => list.map((v) => `${v.id} ${v.name}`).sort().join("\n");
    if (!isOn("live") || names(await api.vaults.list()) !== names(ws.vaults)) setTimeout(() => location.reload(), 1200);
  } catch (e) {
    ws.notice(`Sync failed: ${(e as Error).message}`);
  }
}

export function PeerRibbonButton({ onSettings }: { onSettings: () => void }) {
  const ws = useWorkspace();
  const { links, syncing } = usePeerLinks();
  if (links.length === 0) return null;

  const outgoing = links.filter((l) => l.direction === "outgoing");
  const failed = outgoing.some((l) => l.lastSyncOk === false);
  const last = Math.max(0, ...links.map((l) => l.lastSyncAt ?? 0));
  const label = syncing
    ? "Syncing with the linked servers…"
    : `Sync with ${(outgoing.length ? outgoing : links).map(serverLabel).join(", ")}${failed ? " (the last sync failed)" : ""}`;

  const press = () => {
    if (outgoing.length > 0) return void runPeerSync(ws);
    // Only the server that was given the key can reach the other one.
    const names = links.map((l) => (l.remoteName && l.remoteName !== "Quanta" ? l.remoteName : l.name)).join(", ");
    ws.notice(`${names} starts the sync, because the key was entered there. Press this button on that server to sync now.`);
    onSettings();
  };

  return (
    <button
      className="clickable-icon side-dock-ribbon-action gh-ribbon"
      aria-label={label}
      title={last ? `${label}\nLast sync: ${formatAgo(last, new Date().getTime())}` : label}
      disabled={syncing}
      onClick={press}
    >
      <RefreshCw size={18} className={syncing ? "gh-spin" : undefined} />
      {!syncing && failed && <span className="gh-ribbon-dot is-error" />}
    </button>
  );
}
