"use client";

import { Bot, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type McpKey, type SuggestionReview } from "@/lib/api";
import { copyText } from "@/lib/shares";
import { refreshSuggestions, useSuggestions } from "@/lib/suggestions";
import { formatAgo, useLoad } from "./AdminSettings";
import { DiffView } from "./DiffView";
import { Modal, Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

// ---------- reviewing suggestions ----------

/** Only there while something waits for a review. */
export function SuggestionsRibbonButton({ onOpen }: { onOpen: () => void }) {
  const ws = useWorkspace();
  const count = useSuggestions(ws.vault.id).length;
  if (count === 0) return null;
  const label = `Review suggested changes (${count})`;
  return (
    <button className="clickable-icon side-dock-ribbon-action gh-ribbon" aria-label={label} title={label} onClick={onOpen}>
      <Bot size={18} />
      <span className="gh-ribbon-dot" />
    </button>
  );
}

/** Goes through the suggestions one by one. A note only changes when the user accepts. */
export function SuggestionsDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const list = useSuggestions(vault.id);
  const [position, setPosition] = useState(0);
  const [loaded, setLoaded] = useState<SuggestionReview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const index = Math.min(position, list.length - 1);
  const current = list[index];
  const review = loaded?.id === current?.id ? loaded : null;

  useEffect(() => {
    void refreshSuggestions(vault.id).catch(() => {});
  }, [vault.id]);

  const id = current?.id;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    // Compared with what is on the screen, so unsaved typing has to be saved first.
    saves
      .flush()
      .then(() => api.suggestions.review(vault.id, id))
      .then(
        (r) => !cancelled && setLoaded(r),
        (e: Error) => !cancelled && setError(e.message),
      );
    return () => {
      cancelled = true;
    };
  }, [id, attempt, vault.id, saves]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
      setAttempt((n) => n + 1); // show the note as it is now
    }
    await refreshSuggestions(vault.id).catch(() => {});
    setBusy(false);
  };

  const go = (to: number) => {
    setError(null);
    setPosition(to);
  };

  return (
    <Modal title="Suggested changes" onClose={onClose} className="mod-ai">
      {!current && <p className="modal-message">Nothing is waiting for your review.</p>}
      {current && (
        <>
          <p className="modal-message">
            <b>{current.app}</b> {current.isNew ? "suggests a new note" : "suggests a change to"} <b>{current.path}</b>
            {current.reason && <>: {current.reason}</>}
          </p>
          {!review && !error && <p className="setting-item-description">Loading…</p>}
          {review?.problem && <p className="setting-error">{review.problem}</p>}
          {review && review.after !== null && <DiffView before={review.before} after={review.after} />}
        </>
      )}
      {error && <p className="setting-error">{error}</p>}
      <div className="modal-button-container">
        {list.length > 1 && (
          <span className="suggestion-position">
            <button disabled={busy || index === 0} onClick={() => go(index - 1)}>
              Previous
            </button>
            {index + 1} of {list.length}
            <button disabled={busy || index === list.length - 1} onClick={() => go(index + 1)}>
              Next
            </button>
          </span>
        )}
        {current ? (
          <>
            {review?.after != null && (
              <button
                className="mod-cta"
                disabled={busy}
                onClick={() => run(async () => vault.receive(await api.suggestions.accept(vault.id, review.id, review.version)))}
              >
                Accept
              </button>
            )}
            <button disabled={busy} onClick={() => run(() => api.suggestions.reject(vault.id, current.id))}>
              Reject
            </button>
          </>
        ) : (
          <button onClick={onClose}>Close</button>
        )}
      </div>
    </Modal>
  );
}

// ---------- settings ----------

/** Settings → Connected AI apps: the keys that let Claude and others read a vault. */
export function ConnectedAppsSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.mcpKeys.list);
  const [now] = useState(() => Date.now());
  const [name, setName] = useState("Claude");
  const [vaultId, setVaultId] = useState(ws.vault.id);
  const [canSuggest, setCanSuggest] = useState(true);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setCreated((await api.mcpKeys.create({ name, vaultId, canSuggest })).key);
      reload();
    } catch (err) {
      ws.notice((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (key: McpKey) => {
    if (!(await ws.askConfirm(`Disconnect ${key.name}?`, "Its key stops working at once. Changes it has suggested stay until you review them.", "Disconnect"))) return;
    try {
      await api.mcpKeys.remove(key.id);
    } catch (err) {
      ws.notice((err as Error).message);
    }
    reload();
  };

  return (
    <>
      <h2>Connected AI apps</h2>
      <p className="setting-item-description">
        Let Claude, Claude Code, Cursor or another app that supports MCP search and read a vault. You sign in to the app itself, so it works with the
        subscription you have there and needs no API key. The notes it reads are sent to that app&apos;s provider.
      </p>
      {error && <p className="setting-error">{error}</p>}
      {data && !data.enabled && <p className="setting-error">The admin has turned connected apps off on this server.</p>}
      {created && <NewKey value={created} onDone={() => setCreated(null)} />}
      {data?.enabled && !created && (
        <form className="gh-panel gh-form" onSubmit={create}>
          <div className="gh-panel-title">Connect an app</div>
          <div className="gh-field-row">
            <label className="gh-field">
              <span>Name</span>
              <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="gh-field">
              <span>Vault</span>
              <select className="dropdown" value={vaultId} onChange={(e) => setVaultId(e.target.value)}>
                {ws.vaults.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="admin-checkbox">
            <input type="checkbox" checked={canSuggest} onChange={(e) => setCanSuggest(e.target.checked)} /> Let it suggest changes. Nothing is saved until
            you accept it here.
          </label>
          <div className="setting-actions">
            <button type="submit" className="mod-cta" disabled={busy}>
              Create key
            </button>
          </div>
        </form>
      )}
      {data?.keys.map((key) => (
        <Setting
          key={key.id}
          name={key.name}
          description={`${key.vaultName} · ${key.canSuggest ? "can read and suggest changes" : "can only read"} · ${key.lastUsedAt ? `used ${formatAgo(key.lastUsedAt, now)}` : "never used"}`}
        >
          <button onClick={() => remove(key)}>Disconnect</button>
        </Setting>
      ))}
    </>
  );
}

function NewKey({ value, onDone }: { value: string; onDone: () => void }) {
  const url = `${location.origin}/api/mcp`;
  // The Claude app connects from Anthropic's servers, which only reach public HTTPS addresses on the standard port.
  const reachable = location.protocol === "https:" && location.port === "";
  return (
    <div className="setting-key">
      <div className="gh-panel-title">Copy the key now. It is not shown again.</div>
      <CopyRow label="Key" value={value} />
      <CopyRow label="Address" value={url} />
      <p className="setting-item-description">
        <b>Claude app (web, desktop and phone):</b> in Claude&apos;s settings, open Connectors and add a custom connector. Enter the address, choose the
        sign-in method &quot;API key&quot; with the header &quot;authorization&quot;, and paste the key.
      </p>
      {!reachable && (
        <p className="setting-error">
          The Claude app cannot reach {location.origin}: it needs a public https:// address on the standard port. Apps on your own computer, such as Claude
          Code, can use it.
        </p>
      )}
      <p className="setting-item-description">
        <b>Claude Code:</b> run this command.
      </p>
      <CopyRow label="Command" value={`claude mcp add --transport http notes-vault ${url} --header "Authorization: Bearer ${value}"`} />
      <div className="setting-actions">
        <button className="mod-cta" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const ws = useWorkspace();
  return (
    <div className="share-link">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} />
      <button
        type="button"
        onClick={() =>
          copyText(value).then(
            () => ws.notice(`${label} copied.`),
            (e) => ws.notice(e.message),
          )
        }
      >
        <Copy size={14} /> Copy
      </button>
    </div>
  );
}
