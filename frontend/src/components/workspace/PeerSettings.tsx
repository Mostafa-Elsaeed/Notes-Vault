"use client";

// Admin → "Linked servers": two-way sync of all accounts, vaults and notes with other Notes Vault servers.

import { useState } from "react";
import { api, type PeerLink } from "@/lib/api";
import { formatAgo, useLoad } from "./AdminSettings";
import { Setting } from "./ui";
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
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [interval, setSyncInterval] = useState(15);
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
    }
  };

  const rename = async () => {
    const name = await ws.askText("Name of this server", data?.serverName, "Other servers show this name.");
    if (name) await run("name", () => api.admin.renameServer(name));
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
      const link = await api.admin.connectPeer({ url, key, intervalMinutes: interval });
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

  const sync = (link: PeerLink) =>
    run(link.id, async () => {
      const result = await api.admin.syncPeer(link.id);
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

  const changeInterval = (link: PeerLink, minutes: number) =>
    run(link.id, () => api.admin.updatePeer(link.id, { intervalMinutes: minutes }));

  if (error) return <p className="setting-error">{error}</p>;
  if (!data) return <p className="setting-item-description">Loading…</p>;

  return (
    <>
      <h2>Linked servers</h2>
      <p className="setting-item-description">
        Keep several Notes Vault servers in step, for example one at home and one in the cloud. Linked servers copy every
        account, vault and note to each other, both ways. If a note changed on both servers, both versions are kept. Admin
        rights, GitHub links and server settings stay on each server.
      </p>

      <Setting name="This server" description={`Other servers see it as "${data.serverName}".`}>
        <button onClick={rename} disabled={busy !== null}>
          Rename
        </button>
      </Setting>

      {data.links.length > 0 && (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Server</th>
              <th>Last sync</th>
              <th>Sync</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.links.map((link) => (
              <tr key={link.id}>
                <td>
                  <div>{link.name}</div>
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
                <td>
                  {link.direction === "outgoing" ? (
                    <select
                      className="dropdown"
                      value={link.intervalMinutes}
                      disabled={busy !== null}
                      onChange={(e) => changeInterval(link, Number(e.target.value))}
                    >
                      {INTERVALS.map((i) => (
                        <option key={i.value} value={i.value}>
                          {i.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="setting-item-description">Run by the other server</span>
                  )}
                </td>
                <td className="admin-actions">
                  {link.direction === "outgoing" && (
                    <button className="mod-cta" disabled={busy !== null} onClick={() => sync(link)}>
                      {busy === link.id ? "Syncing…" : "Sync now"}
                    </button>
                  )}
                  <button className="mod-warning" disabled={busy !== null} onClick={() => remove(link)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Let another server link to this one</h3>
      <p className="setting-item-description">
        Create a key here, then enter this server&apos;s address and the key on the other server. Anyone with the key can
        read and change all data on this server, so treat it like an admin password and only use it over HTTPS.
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
      <Setting name="New key">
        <button onClick={createKey} disabled={busy !== null}>
          Create key
        </button>
      </Setting>

      <h3>Link this server to another one</h3>
      <form onSubmit={connect}>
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
          <button type="submit" className="mod-cta" disabled={busy !== null}>
            {busy === "connect" ? "Linking…" : "Link and sync"}
          </button>
        </div>
      </form>
    </>
  );
}
