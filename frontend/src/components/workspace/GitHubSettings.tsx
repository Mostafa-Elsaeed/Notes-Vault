"use client";

// "GitHub sync" section of the settings modal. Every vault links to its own repository: the list on top shows
// all of the user's vaults and where each one syncs; the panel below sets up or manages the selected vault.

import { CircleAlert, CircleCheck, CircleDashed, ExternalLink, FolderGit2, RefreshCw, TOOL_ICONS } from "@/components/ui/appIcons";
import { useEffect, useState } from "react";
import { Select } from "@/components/ui/Select";
import { api, type GitHubLink } from "@/lib/api";
import { intervalLabel, setGitHubLink, refreshGitHub, SYNC_INTERVALS, syncGitHub, useGitHub } from "@/lib/githubSync";
import { formatAgo } from "./AdminSettings";
import { OwnFeature } from "./OwnFeature";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

/**
 * Saves pending edits, syncs a vault with GitHub and reports the result. When the sync changed files in the open
 * vault, the page reloads so every open note shows the new content.
 */
export async function runGitHubSync(ws: Workspace, vaultId = ws.vault.id) {
  await ws.saves.flush();
  try {
    const result = await syncGitHub(vaultId);
    ws.notice(`GitHub sync: ${result.message}`);
    for (const warning of result.warnings.slice(0, 3)) ws.notice(warning);
    if (vaultId === ws.vault.id && result.pulled + result.deletedLocally + result.conflicts > 0) {
      setTimeout(() => location.reload(), 1200);
    }
    return true;
  } catch (e) {
    ws.notice(`GitHub sync failed: ${(e as Error).message}`);
    return false;
  }
}

export function GitHubSettings() {
  const ws = useWorkspace();
  const [selected, setSelected] = useState(ws.vault.id);
  const vault = ws.vaults.find((v) => v.id === selected) ?? ws.vault;

  return (
    <OwnFeature id="github" title="GitHub sync" name="Enable GitHub sync" description="Vaults in GitHub repositories. When off, its button and commands are hidden, and your vaults do not sync by themselves. The links are kept.">
      <p className="setting-item-description">
        Keep a vault in a GitHub repository and edit it anywhere, including from Obsidian with the Obsidian Git plugin.
        Changes go both ways. <b>Each vault has its own repository</b>, so &quot;Work&quot; and &quot;Personal&quot; can
        sync to different repositories.
      </p>

      <div className="gh-vault-list" role="tablist" aria-label="Vaults">
        {ws.vaults.map((v) => (
          <VaultStatusRow key={v.id} id={v.id} name={v.name} current={v.id === ws.vault.id} active={v.id === selected} onSelect={() => setSelected(v.id)} />
        ))}
      </div>

      <GitHubVaultPanel key={vault.id} vaultId={vault.id} vaultName={vault.name} />
    </OwnFeature>
  );
}

function StatusIcon({ link, syncing, size = 14 }: { link: GitHubLink | null; syncing?: boolean; size?: number }) {
  if (syncing) return <RefreshCw size={size} className="gh-spin gh-muted" />;
  if (!link?.linked) return <CircleDashed size={size} className="gh-muted" />;
  if (link.lastSyncOk === false) return <CircleAlert size={size} className="gh-error" />;
  return <CircleCheck size={size} className={link.lastSyncAt ? "gh-ok" : "gh-muted"} />;
}

export function VaultStatusRow(props: { id: string; name: string; current: boolean; active: boolean; onSelect: () => void }) {
  const { link, syncing } = useGitHub(props.id);
  return (
    <button
      role="tab"
      aria-selected={props.active}
      className={`gh-vault-row${props.active ? " is-active" : ""}`}
      onClick={props.onSelect}
    >
      <StatusIcon link={link} syncing={syncing} />
      <span className="gh-vault-name">
        {props.name}
        {props.current && <span className="gh-tag">open</span>}
      </span>
      <span className="gh-vault-repo">{link?.linked ? `${link.owner}/${link.repo}` : "Not linked"}</span>
    </button>
  );
}

export function GitHubVaultPanel({ vaultId, vaultName }: { vaultId: string; vaultName: string }) {
  const ws = useWorkspace();
  const { link, error: loadError, syncing } = useGitHub(vaultId);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (loadError && !link) return <p className="setting-error">{loadError}</p>;
  if (!link) return <p className="setting-item-description">Loading…</p>;

  if (!link.linked) {
    return (
      <div className="gh-panel">
        <div className="gh-panel-title">Link &quot;{vaultName}&quot; to GitHub</div>
        <ol className="gh-steps">
          <li>
            <b>Create a repository</b> on GitHub for this vault. A new, empty, private repository is best.{" "}
            <a href="https://github.com/new" target="_blank" rel="noreferrer">
              New repository <ExternalLink size={12} />
            </a>
          </li>
          <li>
            <b>Create a fine-grained token.</b> Under <i>Repository access</i> choose <i>Only select repositories</i> and pick
            that repository. Under <i>Permissions → Contents</i> choose <i>Read and write</i>.{" "}
            <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              New token <ExternalLink size={12} />
            </a>
          </li>
          <li>
            <b>Enter both below.</b> The first sync copies the vault to the repository, or the repository into the vault. Whoever can write to
            the repository can change your notes, and also your community plugins, so only share it with people you trust.
          </li>
        </ol>
        <LinkForm vaultId={vaultId} link={link} onDone={() => setEditing(false)} />
      </div>
    );
  }

  const repoUrl = link.repoUrl ?? `https://github.com/${link.owner}/${link.repo}`;
  const failed = link.lastSyncOk === false;
  return (
    <div className="gh-panel">
      <div className="gh-card">
        <FolderGit2 size={28} className="gh-card-icon" />
        <div className="gh-card-main">
          <a className="gh-card-repo" href={repoUrl} target="_blank" rel="noreferrer">
            {link.owner}/{link.repo} <ExternalLink size={13} />
          </a>
          <div className="gh-card-meta">
            <span className="gh-tag">{link.branch}</span>
            <span>{intervalLabel(link.intervalMinutes)}</span>
          </div>
          <div className={`gh-card-status${failed ? " is-error" : ""}`}>
            <StatusIcon link={link} syncing={syncing} />
            <span>
              {syncing
                ? "Syncing…"
                : link.lastSyncAt
                  ? `${failed ? "Last sync failed" : "Synced"} ${formatAgo(link.lastSyncAt, now)}`
                  : "Not synced yet"}
              {!syncing && link.lastMessage && <span className="gh-muted"> · {link.lastMessage}</span>}
              {!syncing && !failed && link.lastCommitSha && (
                <a className="gh-muted" href={`${repoUrl}/commit/${link.lastCommitSha}`} target="_blank" rel="noreferrer">
                  {" "}
                  · {link.lastCommitSha.slice(0, 7)}
                </a>
              )}
            </span>
          </div>
        </div>
        <button className="mod-cta gh-sync-button" disabled={syncing} onClick={() => void runGitHubSync(ws, vaultId)}>
          <RefreshCw size={14} className={syncing ? "gh-spin" : undefined} />
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>

      {editing ? (
        <LinkForm vaultId={vaultId} link={link} onDone={() => setEditing(false)} />
      ) : (
        <div className="setting-actions">
          <button
            className="mod-warning"
            onClick={async () => {
              const ok = await ws.askConfirm(
                `Unlink "${vaultName}" from GitHub?`,
                "Syncing stops and the saved token is deleted. Files stay in the vault and in the repository.",
                "Unlink",
              );
              if (!ok) return;
              await api.github.unlink(vaultId);
              await refreshGitHub(vaultId);
            }}
          >
            Unlink
          </button>
          <button onClick={() => setEditing(true)}>Change settings</button>
        </div>
      )}
    </div>
  );
}

function LinkForm({ vaultId, link, onDone }: { vaultId: string; link: GitHubLink; onDone: () => void }) {
  const ws = useWorkspace();
  const [repository, setRepository] = useState(link.linked ? `${link.owner}/${link.repo}` : "");
  const [branch, setBranch] = useState(link.branch ?? "");
  const [token, setToken] = useState("");
  const [interval, setSyncInterval] = useState(link.linked ? link.intervalMinutes : 15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api.github.save(vaultId, {
        repository,
        branch: branch || undefined,
        token: token || undefined,
        intervalMinutes: interval,
      });
      setGitHubLink(vaultId, saved);
      onDone();
      if (link.linked) {
        ws.notice("GitHub settings saved.");
      } else {
        ws.notice(`Linked to ${saved.owner}/${saved.repo}. Syncing…`);
        await runGitHubSync(ws, vaultId);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="gh-form" onSubmit={save}>
      <label className="gh-field">
        <span>Repository</span>
        <input required placeholder="you/my-notes  or  https://github.com/you/my-notes" spellCheck={false} value={repository} onChange={(e) => setRepository(e.target.value)} />
      </label>
      <label className="gh-field">
        <span>Personal access token</span>
        <input
          type="password"
          autoComplete="off"
          required={!link.linked}
          placeholder={link.linked ? "Saved. Enter a new one only to replace it" : "github_pat_…"}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <small>Stored encrypted on this server and never shown again.</small>
      </label>
      <div className="gh-field-row">
        <label className="gh-field">
          <span>Branch</span>
          <input placeholder="Default branch" spellCheck={false} value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
        <label className="gh-field">
          <span>Sync automatically</span>
          <Select aria-label="Sync automatically" value={interval} options={SYNC_INTERVALS} onChange={setSyncInterval} />
        </label>
      </div>
      {error && <p className="setting-error">{error}</p>}
      <div className="setting-actions">
        {link.linked && (
          <button type="button" onClick={onDone} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className="mod-cta" disabled={busy}>
          {busy ? "Checking…" : link.linked ? "Save" : "Link and sync"}
        </button>
      </div>
    </form>
  );
}

/**
 * Left ribbon button: syncs the open vault with GitHub, or opens the GitHub settings when the vault is not linked
 * yet. A dot shows the state of the last sync.
 */
export function GitHubRibbonButton({ onSetup }: { onSetup: () => void }) {
  const ws = useWorkspace();
  const { link, syncing } = useGitHub(ws.vault.id);
  const [now, setNow] = useState(() => Date.now());
  const linked = !!link?.linked;
  const failed = linked && link?.lastSyncOk === false;
  const label = !linked
    ? "GitHub sync: set up for this vault"
    : syncing
      ? `Syncing with ${link!.owner}/${link!.repo}…`
      : `Sync with GitHub (${link!.owner}/${link!.repo})${
          link!.lastSyncAt ? ` · ${failed ? "last sync failed" : "synced"} ${formatAgo(link!.lastSyncAt, now)}` : ""
        }`;

  return (
    <button
      className="clickable-icon side-dock-ribbon-action gh-ribbon"
      aria-label={label}
      title={label}
      disabled={syncing}
      onMouseEnter={() => setNow(Date.now())}
      onClick={() => (linked ? void runGitHubSync(ws) : onSetup())}
    >
      {syncing ? <RefreshCw size={18} className="gh-spin" /> : <TOOL_ICONS.github size={18} />}
      {linked && !syncing && <span className={`gh-ribbon-dot${failed ? " is-error" : ""}`} />}
    </button>
  );
}
