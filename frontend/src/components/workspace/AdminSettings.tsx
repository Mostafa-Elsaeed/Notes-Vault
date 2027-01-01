"use client";

// Admin sections of the settings modal: server overview, user management and server-wide settings.
// The server checks the admin role on every call; these sections are only shown to admins.

import { Ban, CircleCheck, KeyRound, MoreVertical, Server, ShieldCheck, ShieldOff, Trash2, UserPlus } from "@/components/ui/appIcons";
import { useCallback, useEffect, useState } from "react";
import { api, type AdminStats, type AdminUser, type ServerSettings } from "@/lib/api";
import { bytesToGb, gbToBytes } from "@/lib/quota";
import { FEATURE_GROUPS, type FeatureId, setFeatures, useServerFeatures } from "@/lib/features";
import { type MenuItem, Setting, Toggle } from "./ui";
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

/** A user's storage limit for the table: their own, the server default, or none. */
function quotaLabel(bytes: number | null) {
  if (bytes === null) return "Default";
  return bytes > 0 ? formatBytes(bytes) : "No limit";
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
    { label: "Users", value: String(stats.users), note: `${stats.admins} admin, ${stats.disabledUsers} disabled${stats.demos ? `, and ${stats.demos} trying the demo` : ""}` },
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
  const [adding, setAdding] = useState(false);

  const run = async (action: () => Promise<void>, done?: string) => {
    try {
      await action();
      if (done) ws.notice(done);
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reload();
  };

  const resetPassword = async (user: AdminUser) => {
    const password = await ws.askText(
      `New password for ${user.email}`,
      "",
      "At least 8 characters with upper and lower case, a digit and a symbol. Their open sessions end within a minute.",
    );
    if (password) await run(() => api.admin.resetPassword(user.id, password), "Password changed.");
  };

  const setQuota = async (user: AdminUser) => {
    const input = await ws.askText(
      `Storage limit for ${user.email}`,
      user.storageQuotaBytes === null ? "" : bytesToGb(user.storageQuotaBytes),
      "In GB. 0 means no limit. Leave empty to use the server default.",
    );
    if (input === null) return;
    if (input === "") {
      await run(() => api.admin.setQuota(user.id, null), "Now uses the server default.");
      return;
    }
    const bytes = gbToBytes(input);
    if (bytes === "invalid") {
      ws.notice("Enter a number of GB, 0 for no limit, or nothing for the server default.");
      return;
    }
    await run(() => api.admin.setQuota(user.id, bytes), "Storage limit changed.");
  };

  const deleteUser = async (user: AdminUser) => {
    const ok = await ws.askConfirm(
      `Delete ${user.email}?`,
      `Their ${user.vaults} vault(s) and ${user.files} file(s) are deleted permanently. This cannot be undone.`,
      "Delete",
    );
    if (ok) await run(() => api.admin.deleteUser(user.id), "User deleted.");
  };

  /** The row's ⋮ menu. Admins cannot change their own role, disable or delete themselves, so those are left out. */
  const openMenu = (user: AdminUser, button: HTMLElement) => {
    const self = user.email === ws.email;
    const items: MenuItem[] = [];
    if (!self) {
      items.push(
        user.isAdmin
          ? { title: "Remove admin", icon: <ShieldOff size={16} />, onClick: () => void run(() => api.admin.updateUser(user.id, { isAdmin: false })) }
          : { title: "Make admin", icon: <ShieldCheck size={16} />, onClick: () => void run(() => api.admin.updateUser(user.id, { isAdmin: true })) },
        user.isDisabled
          ? { title: "Enable account", icon: <CircleCheck size={16} />, onClick: () => void run(() => api.admin.updateUser(user.id, { isDisabled: false })) }
          : { title: "Disable account", icon: <Ban size={16} />, onClick: () => void run(() => api.admin.updateUser(user.id, { isDisabled: true })) },
      );
    }
    items.push(
      { title: "Reset password", icon: <KeyRound size={16} />, onClick: () => void resetPassword(user) },
      { title: "Set storage limit", icon: <Server size={16} />, onClick: () => void setQuota(user) },
    );
    if (!self) {
      items.push({ separator: true }, { title: "Delete user", icon: <Trash2 size={16} />, danger: true, onClick: () => void deleteUser(user) });
    }
    const rect = button.getBoundingClientRect();
    ws.showMenu({ clientX: rect.right - 190, clientY: rect.bottom + 4 }, items);
  };

  return (
    <>
      <div className="admin-heading">
        <h2>Users</h2>
        {!adding && (
          <button className="mod-cta admin-heading-action" onClick={() => setAdding(true)}>
            <UserPlus size={15} /> Add user
          </button>
        )}
      </div>
      {adding && (
        <AddUserForm
          onRetryNeeded={reload}
          onCancel={() => setAdding(false)}
          onDone={(email) => {
            setAdding(false);
            ws.notice(`Account created for ${email}.`);
            reload();
          }}
        />
      )}
      {error && <p className="setting-error">{error}</p>}
      {!users && !error && <p className="setting-item-description">Loading…</p>}
      {users && (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Email</th>
              <th className="hide-phone">Vaults</th>
              <th className="hide-phone">Files</th>
              <th className="hide-phone">Storage</th>
              <th className="hide-phone">Limit</th>
              <th className="hide-phone">Last seen</th>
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
                <td className="hide-phone">{u.vaults}</td>
                <td className="hide-phone">{u.files}</td>
                <td className="hide-phone">{formatBytes(u.storageBytes)}</td>
                <td className="hide-phone">{quotaLabel(u.storageQuotaBytes)}</td>
                <td className="hide-phone" title={u.createdAt ? `Joined ${new Date(u.createdAt).toLocaleString()}` : undefined}>
                  {formatAgo(u.lastSeenAt, now)}
                </td>
                <td className="admin-row-menu">
                  <button
                    className="clickable-icon"
                    aria-label={`Actions for ${u.email}`}
                    title="Actions"
                    onClick={(e) => openMenu(u, e.currentTarget)}
                  >
                    <MoreVertical size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function AddUserForm({
  onCancel,
  onDone,
  onRetryNeeded,
}: {
  onCancel: () => void;
  onDone: (email: string) => void;
  onRetryNeeded: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.admin.createUser({ email: email.trim(), password, isAdmin });
      onDone(email.trim());
    } catch (err) {
      setError((err as Error).message);
      // Without an answer we cannot tell whether the account was made, so show the current list.
      if ((err as { status?: number }).status === 0) onRetryNeeded();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="gh-panel gh-form admin-add-user" onSubmit={submit}>
      <div className="gh-panel-title">Add a user</div>
      <p className="setting-item-description">
        Creates the account right away, even when sign-ups are closed. Give the person their email and password; they can
        sign in at once.
      </p>
      <div className="gh-field-row">
        <label className="gh-field">
          <span>Email</span>
          <input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        </label>
        <label className="gh-field">
          <span>Password</span>
          <input type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <small>8+ characters with upper and lower case, a digit and a symbol.</small>
        </label>
      </div>
      <label className="admin-checkbox">
        <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} /> Make this user an admin
      </label>
      {error && <p className="setting-error">{error}</p>}
      <div className="setting-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="mod-cta" disabled={busy}>
          {busy ? "Creating…" : "Create user"}
        </button>
      </div>
    </form>
  );
}

export function AdminServerSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.admin.settings);

  const save = async (update: Partial<ServerSettings>) => {
    if (!data) return;
    try {
      // As they are now: the switches below may have changed some of them.
      await api.admin.saveSettings({ ...(await api.admin.settings()), ...update });
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reload();
  };

  const changeDefaultQuota = async () => {
    if (!data) return;
    const input = await ws.askText("Storage per user", bytesToGb(data.storageQuotaBytes), "In GB. 0 means no limit.");
    if (input === null) return;
    const bytes = gbToBytes(input);
    if (bytes === "invalid") {
      ws.notice("Enter a number of GB, or 0 for no limit.");
      return;
    }
    await save({ storageQuotaBytes: bytes });
  };

  const { data: identity, reload: reloadIdentity } = useLoad(api.admin.peers);
  const renameServer = async () => {
    const name = await ws.askText("Server name", identity?.serverName, "Shown to linked servers and in this panel.");
    if (!name) return;
    try {
      await api.admin.renameServer(name);
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reloadIdentity();
  };

  return (
    <>
      <h2>Server settings</h2>
      {error && <p className="setting-error">{error}</p>}
      <Setting name="Server name" description={identity ? `"${identity.serverName}". Linked servers show this name.` : "Loading…"}>
        <button onClick={renameServer} disabled={!identity}>
          Rename
        </button>
      </Setting>
      {data && (
        <>
          <Setting name="Allow sign-ups" description="Let new people create an account on the sign-in page. Admins can always manage existing users.">
            <Toggle value={data.allowRegistration} onChange={(allowRegistration) => save({ allowRegistration })} />
          </Setting>
          <Setting
            name="Storage per user"
            description={`How much each account may store by default — ${data.storageQuotaBytes > 0 ? formatBytes(data.storageQuotaBytes) : "no limit"}. A user's own limit, set from their menu, overrides it.`}
          >
            <button onClick={changeDefaultQuota}>Change</button>
          </Setting>
          <h3>Features</h3>
          <p className="setting-item-description">
            For everyone on this server. Turning one off hides it and never deletes anything. Other open devices follow when they are looked at again.
          </p>
          <FeatureSwitches />
        </>
      )}
    </>
  );
}

function FeatureSwitches() {
  const ws = useWorkspace();
  const states = useServerFeatures();
  const [busy, setBusy] = useState(false);
  const change = async (id: FeatureId, on: boolean) => {
    setBusy(true);
    try {
      setFeatures(await api.admin.setFeature(id, on));
      if (id === "plugins") ws.notice("Reload the app to apply this to installed plugins.");
    } catch (e) {
      ws.notice((e as Error).message);
    }
    setBusy(false);
  };
  return FEATURE_GROUPS.map((group) => (
    <section key={group.title} aria-label={group.title}>
      <h4 className="feature-group">{group.title}</h4>
      {group.features.map((f) => (
        <Setting key={f.id} name={f.name} description={f.description}>
          <Toggle value={states[f.id] !== false} label={f.name} onChange={(on) => !busy && void change(f.id, on)} />
        </Setting>
      ))}
    </section>
  ));
}
