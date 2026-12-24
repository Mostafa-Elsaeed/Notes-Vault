"use client";

// "GitHub sync" section of the settings modal: links the current vault to a GitHub repository.

import { useCallback, useEffect, useState } from "react";
import { api, type GitHubLink } from "@/lib/api";
import { formatAgo } from "./AdminSettings";
import { Setting } from "./ui";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

const INTERVALS = [
  { value: 0, label: "Only when I click Sync" },
  { value: 5, label: "Every 5 minutes" },
  { value: 15, label: "Every 15 minutes" },
  { value: 30, label: "Every 30 minutes" },
  { value: 60, label: "Every hour" },
  { value: 360, label: "Every 6 hours" },
  { value: 1440, label: "Once a day" },
];

/**
 * Saves pending edits, syncs the vault with GitHub and reports the result. When the sync changed files here,
 * the page reloads so every open note shows the new content.
 */
export async function runGitHubSync(ws: Workspace) {
  await ws.saves.flush();
  try {
    const result = await api.github.sync(ws.vault.id);
    ws.notice(`GitHub sync: ${result.message}`);
    for (const warning of result.warnings.slice(0, 3)) ws.notice(warning);
    if (result.pulled + result.deletedLocally + result.conflicts > 0) {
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
  const [link, setLink] = useState<GitHubLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("");
  const [token, setToken] = useState("");
  const [interval, setSyncInterval] = useState(15);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    api.github.get(ws.vault.id).then(
      (value) => {
        setLink(value);
        setNow(Date.now());
        if (value.linked) {
          setRepository(`${value.owner}/${value.repo}`);
          setBranch(value.branch ?? "");
          setSyncInterval(value.intervalMinutes);
        }
      },
      (e: Error) => setError(e.message),
    );
  }, [ws.vault.id]);
  useEffect(load, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api.github.save(ws.vault.id, {
        repository,
        branch: branch || undefined,
        token: token || undefined,
        intervalMinutes: interval,
      });
      setToken("");
      setLink(saved);
      setBranch(saved.branch ?? "");
      ws.notice(link?.linked ? "GitHub settings saved." : `Linked to ${saved.owner}/${saved.repo}. Syncing…`);
      if (!link?.linked) {
        await runGitHubSync(ws);
        load();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setBusy(true);
    await runGitHubSync(ws);
    setBusy(false);
    load();
  };

  const unlink = async () => {
    if (
      !(await ws.askConfirm(
        "Unlink from GitHub?",
        "Automatic syncing stops and the saved token is deleted. Files stay in the vault and in the repository.",
        "Unlink",
      ))
    )
      return;
    await api.github.unlink(ws.vault.id);
    setRepository("");
    setBranch("");
    setToken("");
    load();
  };

  if (!link && !error) return <p className="setting-item-description">Loading…</p>;

  return (
    <>
      <h2>GitHub sync</h2>
      <p className="setting-item-description">
        Keep <b>{ws.vault.name}</b> in a GitHub repository, like the Obsidian Git plugin. Changes go both ways: edits made here
        are committed to GitHub, and commits made elsewhere (another device, Obsidian Git, github.com) come back here. When a note
        changed on both sides, this vault&apos;s version is kept and GitHub&apos;s is saved next to it as a &quot;conflict&quot; copy.
      </p>

      {link?.linked && (
        <Setting
          name="Status"
          description={
            link.lastSyncAt ? `Last sync ${formatAgo(link.lastSyncAt, now)}${link.lastCommitSha ? ` · ${link.lastCommitSha.slice(0, 7)}` : ""}` : "Not synced yet"
          }
        >
          {link.lastMessage && <span className={link.lastSyncOk === false ? "setting-error" : "setting-value"}>{link.lastMessage}</span>}
          <button className="mod-cta" disabled={busy} onClick={sync}>
            {busy ? "Syncing…" : "Sync now"}
          </button>
        </Setting>
      )}

      <form onSubmit={save}>
        <Setting name="Repository" description="owner/name or the repository's github.com URL. A new, empty repository works too.">
          <input
            className="setting-input"
            required
            placeholder="you/my-notes"
            spellCheck={false}
            value={repository}
            onChange={(e) => setRepository(e.target.value)}
          />
        </Setting>
        <Setting name="Branch" description="Leave empty for the repository's default branch.">
          <input className="setting-input" placeholder="main" spellCheck={false} value={branch} onChange={(e) => setBranch(e.target.value)} />
        </Setting>
        <Setting
          name="Personal access token"
          description="On GitHub: Settings → Developer settings → Fine-grained tokens. Give it access to this repository only, with Contents: Read and write. It is stored encrypted on this server."
        >
          <input
            className="setting-input"
            type="password"
            autoComplete="off"
            required={!link?.linked}
            placeholder={link?.linked ? "Saved (enter a new one to replace it)" : "github_pat_…"}
            value={token}
            onChange={(e) => setToken(e.target.value)}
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
        {error && <p className="setting-error">{error}</p>}
        <div className="setting-actions">
          {link?.linked && (
            <button type="button" className="mod-warning" onClick={unlink} disabled={busy}>
              Unlink
            </button>
          )}
          <button type="submit" className="mod-cta" disabled={busy}>
            {link?.linked ? "Save" : "Link and sync"}
          </button>
        </div>
      </form>
    </>
  );
}
