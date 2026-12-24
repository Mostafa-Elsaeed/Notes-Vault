"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { updateSettings, useSettings } from "@/lib/settings";
import { AdminOverview, AdminServerSettings, AdminUsers } from "./AdminSettings";
import { GitHubSettings } from "./GitHubSettings";
import { PeerSettings } from "./PeerSettings";
import { Modal, Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export type Section = "editor" | "appearance" | "vaults" | "account" | "plugins" | "github" | "admin-overview" | "admin-users" | "admin-settings" | "admin-servers";

export function SettingsModal({ onClose, initial = "editor" }: { onClose: () => void; initial?: Section }) {
  const ws = useWorkspace();
  const [section, setSection] = useState<Section>(initial);
  const sections: { id: Section; label: string }[] = [
    { id: "editor", label: "Editor" },
    { id: "appearance", label: "Appearance" },
    { id: "vaults", label: "Vaults" },
    { id: "github", label: "GitHub sync" },
    { id: "plugins", label: "Community plugins" },
    { id: "account", label: "Account" },
  ];
  const adminSections: { id: Section; label: string }[] = ws.isAdmin
    ? [
        { id: "admin-overview", label: "Overview" },
        { id: "admin-users", label: "Users" },
        { id: "admin-settings", label: "Server settings" },
        { id: "admin-servers", label: "Linked servers" },
      ]
    : [];

  return (
    <Modal onClose={onClose} className="mod-settings">
      <div className="vertical-tabs-container">
        <div className="vertical-tab-header">
          <div className="vertical-tab-header-group-title">Options</div>
          {sections.map((s) => (
            <NavItem key={s.id} label={s.label} active={section === s.id} onClick={() => setSection(s.id)} />
          ))}
          {adminSections.length > 0 && <div className="vertical-tab-header-group-title">Server (admin)</div>}
          {adminSections.map((s) => (
            <NavItem key={s.id} label={s.label} active={section === s.id} onClick={() => setSection(s.id)} />
          ))}
        </div>
        <div className="vertical-tab-content">
          {section === "editor" && <EditorSettings />}
          {section === "appearance" && <AppearanceSettings />}
          {section === "vaults" && <VaultSettings />}
          {section === "plugins" && <PluginSettings />}
          {section === "github" && <GitHubSettings />}
          {section === "account" && <AccountSettings />}
          {section === "admin-overview" && <AdminOverview />}
          {section === "admin-users" && <AdminUsers />}
          {section === "admin-settings" && <AdminServerSettings />}
          {section === "admin-servers" && <PeerSettings />}
        </div>
      </div>
    </Modal>
  );
}

function NavItem({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <div className={`vertical-tab-nav-item${active ? " is-active" : ""}`} onClick={onClick}>
      {label}
    </div>
  );
}

function EditorSettings() {
  const s = useSettings();
  return (
    <>
      <h2>Editor</h2>
      <Setting name="Live preview" description="Hide markdown syntax except around the cursor. Turn off for plain source mode.">
        <Toggle value={s.livePreview} onChange={(livePreview) => updateSettings({ livePreview })} />
      </Setting>
      <Setting name="Readable line length" description="Limit maximum line length.">
        <Toggle value={s.readableLineLength} onChange={(readableLineLength) => updateSettings({ readableLineLength })} />
      </Setting>
      <Setting name="Show inline title" description="Display the file name as an editable title at the top of the note.">
        <Toggle value={s.showInlineTitle} onChange={(showInlineTitle) => updateSettings({ showInlineTitle })} />
      </Setting>
    </>
  );
}

function AppearanceSettings() {
  const s = useSettings();
  return (
    <>
      <h2>Appearance</h2>
      <Setting name="Base color scheme">
        <select className="dropdown" value={s.theme} onChange={(e) => updateSettings({ theme: e.target.value as "dark" | "light" })}>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
      </Setting>
      <Setting name="Accent color">
        <input type="color" value={s.accentColor} onChange={(e) => updateSettings({ accentColor: e.target.value })} />
      </Setting>
      <Setting name="Font size" description="Font size in pixels for the editor and reading view.">
        <input
          type="range"
          className="slider"
          min={12}
          max={24}
          value={s.fontSize}
          onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })}
        />
        <span className="setting-value">{s.fontSize}</span>
      </Setting>
    </>
  );
}

function VaultSettings() {
  const ws = useWorkspace();
  return (
    <>
      <h2>Vaults</h2>
      {ws.vaults.map((v) => (
        <Setting key={v.id} name={v.name} description={v.id === ws.vault.id ? "Current vault" : undefined}>
          {v.id !== ws.vault.id && <button onClick={() => ws.switchVault(v.id)}>Open</button>}
          <button
            onClick={async () => {
              const name = await ws.askText("Rename vault", v.name);
              if (!name || name === v.name) return;
              try {
                await api.vaults.rename(v.id, name);
                location.reload();
              } catch (e) {
                ws.notice((e as Error).message);
              }
            }}
          >
            Rename
          </button>
          <button
            className="mod-warning"
            onClick={async () => {
              if (!(await ws.askConfirm(`Delete vault "${v.name}"?`, "All notes in this vault will be deleted permanently. This cannot be undone.", "Delete"))) return;
              await api.vaults.remove(v.id);
              location.reload();
            }}
          >
            Delete
          </button>
        </Setting>
      ))}
      <Setting name="Create new vault">
        <button
          className="mod-cta"
          onClick={async () => {
            const name = await ws.askText("Vault name", "New vault");
            if (!name) return;
            try {
              const vault = await api.vaults.create(name);
              ws.switchVault(vault.id);
            } catch (e) {
              ws.notice((e as Error).message);
            }
          }}
        >
          Create
        </button>
      </Setting>
    </>
  );
}

function PluginSettings() {
  return (
    <>
      <h2>Community plugins</h2>
      <p className="setting-item-description">
        Plugin support is the next milestone. Plugins will be stored in this vault under <code>.obsidian/plugins/&lt;id&gt;/</code>{" "}
        (<code>manifest.json</code>, <code>main.js</code>, <code>styles.css</code>, <code>data.json</code>) and loaded through an{" "}
        <code>obsidian</code> API compatibility layer. Plugins marked desktop-only, or that use Node.js / Electron APIs, cannot run in a
        browser.
      </p>
    </>
  );
}

function AccountSettings() {
  const ws = useWorkspace();
  const router = useRouter();
  return (
    <>
      <h2>Account</h2>
      <Setting name="Signed in as" description={ws.email}>
        <button
          onClick={async () => {
            await ws.saves.flush();
            await api.auth.logout();
            router.replace("/login");
          }}
        >
          Log out
        </button>
      </Setting>
    </>
  );
}
