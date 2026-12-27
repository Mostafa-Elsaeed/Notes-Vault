"use client";

// Admin → "Linked servers": sync of all accounts, vaults and notes, both ways or one way, with other Quanta servers.

import { ArrowDownLeft, ArrowUpRight, KeyRound, TriangleAlert, Undo2, Link2, MoreVertical, RefreshCw, Server, Unlink } from "lucide-react";
import { Fragment, useState } from "react";
import { api, type PeerFlow, type PeerLink } from "@/lib/api";
import { refreshPeerLinks } from "@/lib/peerLinks";
import { accountsText, changesText, countChanges, flowWarning, serverLabel, syncPeer } from "@/lib/peerSync";
import { setFeatures } from "@/lib/features";
import { formatAgo, useLoad } from "./AdminSettings";
import { type MenuItem, Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const INTERVALS = [
  { value: 0, label: "Only when I click Sync" },
  { value: 5, label: "Every 5 minutes" },
  { value: 15, label: "Every 15 minutes" },
  { value: 60, label: "Every hour" },
  { value: 1440, label: "Once a day" },
];

export function PeerSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.admin.peers);
  const { data: settings, reload: reloadSettings } = useLoad(api.admin.settings);
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [interval, setSyncInterval] = useState(15);
  const [flow, setFlow] = useState<PeerFlow>("both");
  const [formError, setFormError] = useState<string | null>(null);

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await action();
    } catch (e) {
      ws.notice((e as Error).message);
    } finally {
      setBusy(null);
      reload();
      void refreshPeerLinks().catch(() => {});
    }
  };

  const setEnabled = async (peerSyncEnabled: boolean) => {
    if (!settings) return;
    await run("switch", () => api.admin.setFeature("peers", peerSyncEnabled).then(setFeatures));
    reloadSettings();
  };

  const createKey = async () => {
    const name = await ws.askText("Name of the other server", "", "For example \"Home server\". Used only in this list.");
    if (name === null) return;
    await run("key", async () => setNewKey((await api.admin.createPeerKey(name)).key));
  };

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy("connect");
    try {
      const link = await api.admin.connectPeer({ url, key, intervalMinutes: interval, flow });
      setUrl("");
      setKey("");
      ws.notice(`Linked to ${link.remoteName ?? link.name}. Syncing…`);
      await sync(link);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(null);
      reload();
    }
  };

  const sync = (link: PeerLink, revert = false) =>
    run(link.id, async () => {
      const result = await syncPeer(link.id, undefined, undefined, revert);
      const accounts = accountsText(result.accounts, serverLabel(link));
      if (accounts) ws.notice(accounts);
      ws.notice(`${link.name}: ${result.message}`);
      for (const warning of result.warnings.slice(0, 3)) ws.notice(warning);
    });

  const remove = async (link: PeerLink) => {
    const ok = await ws.askConfirm(
      `Remove the link with ${link.name}?`,
      link.direction === "incoming"
        ? "Its key stops working, so that server can no longer sync with this one. No data is deleted."
        : "Syncing with that server stops. No data is deleted on either server.",
      "Remove",
    );
    if (ok) await run(link.id, () => api.admin.deletePeer(link.id));
  };

  /** The row's ⋮ menu. The server that holds the key runs the sync; the other one can ask for it as long as it listens. */
  const openMenu = (link: PeerLink, button: HTMLElement) => {
    const items: MenuItem[] = [];
    if (link.canSteer) {
      items.push({ title: "Sync now", icon: <RefreshCw size={16} />, onClick: () => void sync(link) }, { separator: true });
    }
    items.push({ title: "Remove link", icon: <Unlink size={16} />, danger: true, onClick: () => void remove(link) });
    const rect = button.getBoundingClientRect();
    ws.showMenu({ clientX: rect.right - 170, clientY: rect.bottom + 4 }, items);
  };

  const changeInterval = (link: PeerLink, minutes: number) =>
    run(link.id, async () => {
      await api.admin.updatePeer(link.id, { intervalMinutes: minutes });
      ws.notice(link.direction === "incoming" ? `${link.name} takes this over within half a minute.` : "The other server shows the same time within half a minute.");
    });

  const changeFlow = async (link: PeerLink, to: PeerFlow) => {
    const server = serverLabel(link);
    const title = to === "both" ? `Sync both ways with ${server}?` : to === "receive" ? `Only receive from ${server}?` : `Only send to ${server}?`;
    if (!(await ws.askConfirm(title, flowWarning(link, to, server), "Change"))) return;
    await run(link.id, () => api.admin.updatePeer(link.id, { flow: to }));
    // Right away, so that both servers know and the comparison is done.
    if (link.canSteer) await sync(link);
  };

  const revert = async (link: PeerLink) => {
    const server = serverLabel(link);
    const ok = await ws.askConfirm(
      `Revert the changes made here (${changesText(link.localChanges!)})?`,
      `Notes, vault names and passwords become the same as on ${server} again. Changed and added notes are kept for 30 days under Settings → Vaults. Vaults that ${server} does not have stay as they are.`,
      "Revert",
    );
    if (ok) await sync(link, true);
  };

  if (error) return <p className="setting-error">{error}</p>;
  if (!data) return <p className="setting-item-description">Loading…</p>;

  const enabled = settings?.peerSyncEnabled !== false;

  return (
    <>
      <h2>Linked servers</h2>
      <p className="setting-item-description">
        Keep several Quanta servers in step, for example one at home and one in the cloud. Linked servers copy every
        account, vault and note to each other, both ways or one way. If a note changed on both servers, both versions are kept. Admin
        rights, GitHub links and server settings stay on each server.
      </p>

      <div className={`peer-switch${enabled ? " is-on" : ""}`}>
        <Server size={20} />
        <div className="peer-switch-text">
          <div className="peer-switch-title">Server sync is {enabled ? "on" : "off"}</div>
          <div className="setting-item-description">
            {enabled
              ? `This server is "${data.serverName}" to the others. Rename it under Server settings.`
              : "Nothing syncs and other servers are turned away. Your links and keys are kept, so turning it back on picks up where it left off."}
          </div>
        </div>
        <Toggle value={enabled} onChange={(v) => void setEnabled(v)} />
      </div>

      <div className={enabled ? undefined : "peer-disabled"} aria-disabled={!enabled}>
        <h3>Links</h3>
        {data.links.length === 0 && <p className="setting-item-description">No linked servers yet. Add one below.</p>}
        {data.links.length > 0 && (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Server</th>
                <th>Last sync</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.links.map((link) => (
                <Fragment key={link.id}>
                <tr className="peer-row">
                  <td>
                    <div className="peer-name">
                      {link.direction === "outgoing" ? <ArrowUpRight size={14} /> : <ArrowDownLeft size={14} />}
                      {link.name}
                    </div>
                    <div className="setting-item-description">
                      {link.direction === "outgoing" ? link.url : `Connects here with a key${link.remoteName ? ` · ${link.remoteName}` : " · not used yet"}`}
                    </div>
                  </td>
                  <td>
                    <div>{link.lastSyncAt ? formatAgo(link.lastSyncAt, now) : "Never"}</div>
                    {link.lastMessage && (
                      <div className={link.lastSyncOk === false ? "setting-error" : "setting-item-description"}>{link.lastMessage}</div>
                    )}
                  </td>
                  <td className="admin-row-menu">
                    {busy === link.id ? (
                      <span className="clickable-icon" aria-label="Working…" title="Working…">
                        <RefreshCw size={18} className="gh-spin" />
                      </span>
                    ) : (
                      <button
                        className="clickable-icon"
                        aria-label={`Actions for ${link.name}`}
                        title="Actions"
                        disabled={busy !== null || !enabled}
                        onClick={(e) => openMenu(link, e.currentTarget)}
                      >
                        <MoreVertical size={18} />
                      </button>
                    )}
                  </td>
                </tr>
                <tr>
                  <td colSpan={3}>
                    {link.canSteer ? (
                      <div className="peer-options">
                        <label>
                          Direction
                          <select
                            aria-label={`Direction with ${link.name}`}
                            className="dropdown"
                            value={link.flow}
                            disabled={busy !== null || !enabled}
                            onChange={(e) => void changeFlow(link, e.target.value as PeerFlow)}
                          >
                            <option value="both">Both ways</option>
                            <option value="receive">{`${serverLabel(link)} → this server`}</option>
                            <option value="send">{`This server → ${serverLabel(link)}`}</option>
                          </select>
                        </label>
                        <label>
                          Sync
                          <select
                            aria-label={`Sync time with ${link.name}`}
                            className="dropdown"
                            value={link.intervalMinutes}
                            disabled={busy !== null || !enabled}
                            onChange={(e) => changeInterval(link, Number(e.target.value))}
                          >
                            {INTERVALS.map((i) => (
                              <option key={i.value} value={i.value}>
                                {i.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <span className="setting-item-description">{link.remoteName ? "The other server is not listening. Is it on and up to date?" : "Not connected yet"}</span>
                    )}
                    {link.flowPending && <p className="setting-item-description">{serverLabel(link)} takes the new direction over with the next sync.</p>}
                    {countChanges(link.localChanges) > 0 && (
                      <div className="peer-changes" role="status">
                        <TriangleAlert size={18} />
                        <div>
                          <strong>This server is not the same as {serverLabel(link)}: {changesText(link.localChanges!)}.</strong>
                          <p>It was changed here, and it only receives. The changes stay here until {serverLabel(link)} changes the same notes, or until you revert them.</p>
                          {link.localChanges!.paths.length > 0 && <p className="peer-paths">{link.localChanges!.paths.join(", ")}</p>}
                          <button disabled={busy !== null || !enabled || !link.canSteer} onClick={() => void revert(link)}>
                            <Undo2 size={16} /> Revert
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
  
  
        <h3>Add a link</h3>
        <div className="peer-cards">
          <div className="peer-card">
            <div className="peer-card-title"><KeyRound size={16} /> Let another server connect</div>
            <p className="setting-item-description">
              Create a key here, then enter this server&apos;s address and the key on the other server. Anyone with the key
              can read and change all data here, so treat it like an admin password and use it only over HTTPS.
            </p>
            {newKey && (
              <div className="setting-key">
                <p>Copy this key now. It is not shown again.</p>
                <code>{newKey}</code>
                <div className="setting-actions">
                  <button onClick={() => void navigator.clipboard.writeText(newKey).then(() => ws.notice("Key copied."))}>Copy</button>
                  <button onClick={() => setNewKey(null)}>Done</button>
                </div>
              </div>
            )}
      
            <div className="setting-actions">
              <button onClick={createKey} disabled={busy !== null || !enabled}>
                Create key
              </button>
            </div>
          </div>
          <form onSubmit={connect} className="peer-card">
            <div className="peer-card-title"><Link2 size={16} /> Connect to another server</div>
            <p className="setting-item-description">Enter the other server&apos;s address and a key created there. This server then runs the sync. An email with an account on both servers becomes one account, with the password of the other server.</p>
            <Setting name="Address" description="The other server's address, as you open it in the browser.">
              <input
                className="setting-input"
                required
                placeholder="https://notes.example.com"
                spellCheck={false}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </Setting>
            {url.trim().startsWith("http://") && (
              <p className="setting-error">Without HTTPS, notes and password hashes travel unencrypted. Use this only on a private network.</p>
            )}
            <Setting name="Key" description="Created on the other server under Linked servers → Create key.">
              <input
                className="setting-input"
                type="password"
                autoComplete="off"
                required
                placeholder="nvp_…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </Setting>
            <Setting name="Direction">
              <select className="dropdown" aria-label="Direction" value={flow} onChange={(e) => setFlow(e.target.value as PeerFlow)}>
                <option value="both">Both ways</option>
                <option value="receive">Other server → this server (backup)</option>
                <option value="send">This server → other server</option>
              </select>
            </Setting>
            <Setting name="Sync automatically">
              <select className="dropdown" value={interval} onChange={(e) => setSyncInterval(Number(e.target.value))}>
                {INTERVALS.map((i) => (
                  <option key={i.value} value={i.value}>
                    {i.label}
                  </option>
                ))}
              </select>
            </Setting>
            {formError && <p className="setting-error">{formError}</p>}
            <div className="setting-actions">
              <button type="submit" className="mod-cta" disabled={busy !== null || !enabled}>
                {busy === "connect" ? "Linking…" : "Link and sync"}
              </button>
            </div>
          </form>
            </div>
      </div>
    </>
  );
}
