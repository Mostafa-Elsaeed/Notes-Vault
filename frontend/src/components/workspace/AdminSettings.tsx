"use client";

// Admin sections of the settings modal: server overview, user management and server-wide settings.
// The server checks the admin role on every call; these sections are only shown to admins.

import { useCallback, useEffect, useState } from "react";
import { api, type AdminStats, type AdminUser, type ServerSettings } from "@/lib/api";
import { Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

export function formatAgo(ms: number | null, now: number) {
  if (!ms) return "never";
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} days ago`;
  return new Date(ms).toLocaleDateString();
}

function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

/** Loads data for a section and reloads it on demand. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    load().then(
      (value) => {
        setData(value);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );
  }, [load]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

export function AdminOverview() {
  const { data: stats, error } = useLoad(api.admin.stats);
  if (error) return <p className="setting-error">{error}</p>;
  if (!stats) return <p className="setting-item-description">Loading…</p>;
  return <OverviewContent stats={stats} />;
}

function OverviewContent({ stats }: { stats: AdminStats }) {
  const tiles: { label: string; value: string; note?: string }[] = [
    { label: "Users", value: String(stats.users), note: `${stats.admins} admin, ${stats.disabledUsers} disabled` },
    { label: "Vaults", value: String(stats.vaults) },
    { label: "Notes and files", value: String(stats.files), note: `${stats.folders} folders` },
    { label: "Storage", value: formatBytes(stats.storageBytes) },
    {
      label: "GitHub sync",
      value: String(stats.gitHubLinks),
      note: stats.gitHubFailing > 0 ? `${stats.gitHubFailing} failing` : "linked vaults",
    },
  ];
  return (
    <>
      <h2>Overview</h2>
      <div className="admin-stats">
        {tiles.map((t) => (
          <div key={t.label} className="admin-stat">
            <div className="admin-stat-label">{t.label}</div>
            <div className="admin-stat-value">{t.value}</div>
            {t.note && <div className="admin-stat-note">{t.note}</div>}
          </div>
        ))}
      </div>
      <Setting name="Database">{stats.database}</Setting>
      <Setting name="Version">{stats.version}</Setting>
      <Setting name="Running for" description={`Started ${new Date(stats.startedAt).toLocaleString()}`}>
        {formatUptime(stats.uptimeSeconds)}
      </Setting>
      <Setting name="Sign-ups">{stats.allowRegistration ? "Open" : "Closed"}</Setting>
    </>
  );
}

export function AdminUsers() {
  const ws = useWorkspace();
  const { data: users, error, reload } = useLoad(api.admin.users);
  const [now] = useState(() => Date.now());

  const run = async (action: () => Promise<void>, done?: string) => {
    try {
      await action();
      if (done) ws.notice(done);
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reload();
  };

  const actions = (user: AdminUser) => {
    const self = user.email === ws.email;
    return (
      <>
        <button
          disabled={self}
          onClick={() => run(() => api.admin.updateUser(user.id, { isAdmin: !user.isAdmin }))}
          title={self ? "You cannot change your own role" : undefined}
        >
          {user.isAdmin ? "Remove admin" : "Make admin"}
        </button>
        <button disabled={self} onClick={() => run(() => api.admin.updateUser(user.id, { isDisabled: !user.isDisabled }))}>
          {user.isDisabled ? "Enable" : "Disable"}
        </button>
        <button
          onClick={async () => {
            const password = await ws.askText(
              `New password for ${user.email}`,
              "",
              "At least 8 characters with upper and lower case, a digit and a symbol. Their open sessions end within a minute.",
            );
            if (password) await run(() => api.admin.resetPassword(user.id, password), "Password changed.");
          }}
        >
          Reset password
        </button>
        <button
          className="mod-warning"
          disabled={self}
          onClick={async () => {
            if (
              await ws.askConfirm(
                `Delete ${user.email}?`,
                `Their ${user.vaults} vault(s) and ${user.files} file(s) are deleted permanently. This cannot be undone.`,
                "Delete",
              )
            )
              await run(() => api.admin.deleteUser(user.id), "User deleted.");
          }}
        >
          Delete
        </button>
      </>
    );
  };

  return (
    <>
      <h2>Users</h2>
      {error && <p className="setting-error">{error}</p>}
      {!users && !error && <p className="setting-item-description">Loading…</p>}
      {users && (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Email</th>
              <th>Vaults</th>
              <th>Files</th>
              <th>Storage</th>
              <th>Last seen</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.isDisabled ? "is-disabled" : undefined}>
                <td>
                  {u.email}
                  {u.isAdmin && <span className="admin-badge">admin</span>}
                  {u.isDisabled && <span className="admin-badge mod-warning">disabled</span>}
                </td>
                <td>{u.vaults}</td>
                <td>{u.files}</td>
                <td>{formatBytes(u.storageBytes)}</td>
                <td title={u.createdAt ? `Joined ${new Date(u.createdAt).toLocaleString()}` : undefined}>
                  {formatAgo(u.lastSeenAt, now)}
                </td>
                <td className="admin-actions">{actions(u)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function AdminServerSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.admin.settings);

  const save = async (update: Partial<ServerSettings>) => {
    if (!data) return;
    try {
      await api.admin.saveSettings({ ...data, ...update });
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reload();
  };

  return (
    <>
      <h2>Server settings</h2>
      {error && <p className="setting-error">{error}</p>}
      {data && (
        <>
          <Setting name="Allow sign-ups" description="Let new people create an account on the sign-in page. Admins can always manage existing users.">
            <Toggle value={data.allowRegistration} onChange={(allowRegistration) => save({ allowRegistration })} />
          </Setting>
          <Setting name="GitHub sync" description="Let users link their vaults to GitHub repositories. Turning it off stops all syncing; links are kept.">
            <Toggle value={data.gitHubSyncEnabled} onChange={(gitHubSyncEnabled) => save({ gitHubSyncEnabled })} />
          </Setting>
        </>
      )}
    </>
  );
}
