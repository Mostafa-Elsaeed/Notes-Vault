"use client";

import { Copy, TOOL_ICONS } from "@/components/ui/appIcons";
import { useEffect, useMemo, useState } from "react";
import { Select } from "@/components/ui/Select";
import { type Action, actionOf } from "@/lib/agent/actions";
import { AI_APPS, type AiApp, appOf } from "@/lib/agent/connect";
import { api, type McpKey, type SuggestionReview } from "@/lib/api";
import { copyText } from "@/lib/shares";
import { refreshSuggestions, useSuggestions } from "@/lib/suggestions";
import { formatAgo, useLoad } from "./AdminSettings";
import { DiffView } from "./DiffView";
import { ProposedActions } from "./ProposedActions";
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
      <TOOL_ICONS.suggestions size={18} />
      <span className="gh-ribbon-dot" />
    </button>
  );
}

/** Goes through the suggestions one by one. A note only changes when the user accepts. */
export function SuggestionsDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const all = useSuggestions(vault.id);
  const list = useMemo(() => all.filter((s) => !s.action), [all]);
  const toDo = useMemo(
    () =>
      all.flatMap(({ id, app, reason, action: written }) => {
        const action = written && actionOf(written);
        return action ? [{ id, app, reason, action }] : [];
      }),
    [all],
  );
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
      {toDo.length > 0 && <SuggestedActions key={toDo.map((s) => s.id).join()} waiting={toDo} />}
      {!current && !toDo.length && <p className="modal-message">Nothing is waiting for your review.</p>}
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

/** Tasks, habits and what else apps propose, all together. */
function SuggestedActions({ waiting }: { waiting: { id: string; app: string; reason: string | null; action: Action }[] }) {
  const ws = useWorkspace();
  const { id: vaultId } = ws.vault;
  const actions = useMemo(() => waiting.map((w) => w.action), [waiting]);
  const drop = (at: number) => api.suggestions.reject(vaultId, waiting[at].id);
  const reload = () => refreshSuggestions(vaultId).catch(() => {});
  return (
    <>
      <p className="modal-message">
        <b>{[...new Set(waiting.map((w) => w.app))].join(", ")}</b> suggests:
      </p>
      <ProposedActions
        actions={actions}
        reasons={waiting.map((w) => w.reason)}
        // It stops waiting before it is done, so that two devices cannot both do it.
        claim={drop}
        onDone={(outcomes) => {
          for (const { problem } of outcomes) if (problem) ws.notice(problem);
          void reload();
        }}
        onDeclined={() => void Promise.allSettled(waiting.map((_, i) => drop(i))).then(reload)}
      />
    </>
  );
}

// ---------- settings ----------

/** In Settings → AI: the keys that let Claude, Codex and others work with a vault. */
export function ConnectedAppsSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.mcpKeys.list);
  const [now] = useState(() => Date.now());
  const [app, setApp] = useState<AiApp>("claude-code");
  const [name, setName] = useState(appOf("claude-code").name);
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
      <h2>Connect Claude, Codex and other apps</h2>
      <p className="setting-item-description">
        Ask Claude Code or Codex on your computer, or the Claude app, to plan your week or write a note, and accept what it proposes here: notes, tasks,
        habits, and changes of them. You sign in to the app itself, so it works with the subscription you have there and needs no API key. What it reads is
        sent to that app&apos;s provider.
      </p>
      {error && <p className="setting-error">{error}</p>}
      {data && !data.enabled && <p className="setting-error">The admin has turned connected apps off on this server.</p>}
      {created && <NewKey app={app} value={created} onDone={() => setCreated(null)} />}
      {data?.enabled && !created && (
        <form className="gh-panel gh-form" onSubmit={create}>
          <div className="gh-panel-title">Connect an app</div>
          <div className="gh-field-row">
            <label className="gh-field">
              <span>App</span>
              <Select
                aria-label="App"
                value={app}
                options={AI_APPS.map((a) => ({ value: a.id, label: a.label }))}
                onChange={(id) => {
                  // A name of the user's own stays.
                  if (name === appOf(app).name) setName(appOf(id).name);
                  setApp(id);
                }}
              />
            </label>
            <label className="gh-field">
              <span>Name</span>
              <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="gh-field">
              <span>Vault</span>
              <Select aria-label="Vault" value={vaultId} options={ws.vaults.map((v) => ({ value: v.id, label: v.name }))} onChange={setVaultId} />
            </label>
          </div>
          <label className="admin-checkbox">
            <input type="checkbox" checked={canSuggest} onChange={(e) => setCanSuggest(e.target.checked)} /> Let it suggest notes, tasks, habits and changes.
            Nothing is saved until you accept it here.
          </label>
          <div className="setting-actions">
            <button type="submit" className="mod-cta" disabled={busy}>
              Connect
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

function NewKey({ app, value, onDone }: { app: AiApp; value: string; onDone: () => void }) {
  const address = `${location.origin}/api/mcp`;
  const { steps, isOnline } = appOf(app);
  // The Claude app connects from Anthropic's servers, which only reach public HTTPS addresses on the standard port.
  const reachable = !isOnline || (location.protocol === "https:" && location.port === "");
  return (
    <div className="setting-key">
      <div className="gh-panel-title">Do this now. The key is not shown again.</div>
      {!reachable && (
        <p className="setting-error">
          The Claude app cannot reach {location.origin}: it needs a public https:// address on the standard port. Apps on your own computer, such as Claude
          Code and Codex, can use it.
        </p>
      )}
      <ol className="connect-steps">
        {steps(address, value).map((step) => (
          <li key={step.text}>
            {step.text}
            {step.copy?.map((c) => <CopyRow key={c.label} {...c} />)}
          </li>
        ))}
      </ol>
      <p className="setting-item-description">What it proposes shows up under the robot icon in the left sidebar within a few seconds.</p>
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
      {value.includes("\n") ? (
        <textarea readOnly rows={value.split("\n").length} value={value} aria-label={label} onFocus={(e) => e.target.select()} />
      ) : (
        <input readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} />
      )}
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
