"use client";

import { useRouter } from "next/navigation";
import {
  Asterisk,
  Bell,
  Bot,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  GitBranch,
  Globe,
  Keyboard,
  LayoutDashboard,
  ListTodo,
  Mic,
  Moon,
  Network,
  Palette,
  PenLine,
  Puzzle,
  ServerCog,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { useScreen } from "@/lib/screen";
import { setFingerprint, useFingerprint } from "@/lib/androidApp";
import { api } from "@/lib/api";
import { type FeatureId, isOn, useFeature, useFeatures } from "@/lib/features";
import { signOut } from "@/lib/signOut";
import { updateSettings, useSettings } from "@/lib/settings";
import { saveFromServer } from "@/lib/vault/VaultStore";
import { KeptFiles } from "./KeptFiles";
import { AdminAiSettings, AiSettings } from "./Ai";
import { AdminOverview, AdminServerSettings, AdminUsers } from "./AdminSettings";
import { ConnectedAppsSettings } from "./ConnectedApps";
import { GitHubSettings, GitHubVaultPanel, VaultStatusRow } from "./GitHubSettings";
import { ReminderSettings } from "./Reminders";
import { SymbolGuide } from "./SymbolGuide";
import { TaskSettings } from "./TaskSettings";
import { SharedNotesSettings } from "./Sharing";
import { PeerSettings } from "./PeerSettings";
import { AdminVoiceSettings } from "./Voice";
import { Modal, Setting, Toggle } from "./ui";
import { CommunityPluginSettings, PluginSettingTabView, usePluginHost } from "./plugins";
import { ShortcutSettings } from "./ShortcutSettings";
import { ToolSettings } from "./ToolSettings";
import { useWorkspace } from "./WorkspaceContext";

export type Section = "editor" | "appearance" | "shortcuts" | "symbols" | "tools" | "tasks" | "reminders" | "vaults" | "account" | "plugins" | "github" | "shares" | "ai" | "apps" | "admin-overview" | "admin-users" | "admin-settings" | "admin-ai" | "admin-voice" | "admin-servers" | `plugin:${string}`;

type SectionInfo = { id: Section; label: string; icon: React.ReactNode };

export function SettingsModal({ onClose, initial = "editor", vaultId }: { onClose: () => void; initial?: Section; vaultId?: string }) {
  const ws = useWorkspace();
  const [section, setSection] = useState<Section>(initial);
  const phone = useScreen() === "phone";
  // On phones, plain "open settings" starts at the list of sections; a link to a section opens it directly.
  const [listOpen, setListOpen] = useState(initial === "editor");
  const features = useFeatures();
  const needs: Partial<Record<Section, FeatureId>> = { tools: "arrangeTools", tasks: "tasks", reminders: "reminders", shortcuts: "shortcuts", github: "github", shares: "sharing", ai: "ai", apps: "mcp", plugins: "plugins" };
  const allSections: SectionInfo[] = [
    { id: "editor", label: "Editor", icon: <PenLine size={18} /> },
    { id: "appearance", label: "Appearance", icon: <Palette size={18} /> },
    { id: "shortcuts", label: "Keyboard shortcuts", icon: <Keyboard size={18} /> },
    { id: "symbols", label: "Symbols", icon: <Asterisk size={18} /> },
    { id: "tools", label: "Tools and panels", icon: <SlidersHorizontal size={18} /> },
    { id: "tasks", label: "Tasks", icon: <ListTodo size={18} /> },
    { id: "reminders", label: "Reminders", icon: <Bell size={18} /> },
    { id: "vaults", label: "Vaults", icon: <FolderOpen size={18} /> },
    { id: "github", label: "GitHub sync", icon: <GitBranch size={18} /> },
    { id: "shares", label: "Shared notes", icon: <Globe size={18} /> },
    { id: "ai", label: "AI", icon: <Sparkles size={18} /> },
    { id: "apps", label: "Connected AI apps", icon: <Bot size={18} /> },
    { id: "plugins", label: "Community plugins", icon: <Puzzle size={18} /> },
    { id: "account", label: "Account", icon: <UserRound size={18} /> },
  ];
  const sections = allSections.filter((s) => !needs[s.id] || isOn(needs[s.id]!, features));
  const adminSections: SectionInfo[] = ws.isAdmin
    ? [
        { id: "admin-overview", label: "Overview", icon: <LayoutDashboard size={18} /> },
        { id: "admin-users", label: "Users", icon: <Users size={18} /> },
        { id: "admin-settings", label: "Server settings", icon: <ServerCog size={18} /> },
        { id: "admin-ai", label: "AI", icon: <Sparkles size={18} /> },
        { id: "admin-voice", label: "Voice notes", icon: <Mic size={18} /> },
        { id: "admin-servers", label: "Linked servers", icon: <Network size={18} /> },
      ]
    : [];
  // Plugins with options get their own section, as in Obsidian.
  const pluginHost = usePluginHost();
  const pluginSections: SectionInfo[] = pluginHost
    ? [...pluginHost.app.plugins.settingTabs.values()]
        .map((tab) => ({ id: `plugin:${tab.id}` as Section, label: tab.name, icon: <Puzzle size={18} /> }))
        .sort((a, b) => a.label.localeCompare(b.label))
    : [];

  const content = (
    <>
      {section === "editor" && <EditorSettings />}
      {section === "appearance" && <AppearanceSettings />}
      {section === "shortcuts" && <ShortcutSettings />}
      {section === "tools" && <ToolSettings />}
      {section === "tasks" && <TaskSettings />}
      {section === "symbols" && <SymbolGuide />}
      {section === "reminders" && <ReminderSettings />}
      {section === "vaults" && <VaultSettings initialVaultId={vaultId} />}
      {section === "plugins" && (
        <CommunityPluginSettings
          openTab={(id) => {
            setSection(`plugin:${id}`);
            setListOpen(false);
          }}
        />
      )}
      {section.startsWith("plugin:") && <PluginSettingTabView id={section.slice("plugin:".length)} />}
      {section === "github" && <GitHubSettings />}
      {section === "shares" && <SharedNotesSettings />}
      {section === "ai" && <AiSettings />}
      {section === "apps" && <ConnectedAppsSettings />}
      {section === "account" && <AccountSettings />}
      {section === "admin-overview" && <AdminOverview />}
      {section === "admin-users" && <AdminUsers />}
      {section === "admin-settings" && <AdminServerSettings />}
      {section === "admin-ai" && <AdminAiSettings />}
      {section === "admin-voice" && <AdminVoiceSettings />}
      {section === "admin-servers" && <PeerSettings />}
    </>
  );

  if (phone) {
    const current = [...sections, ...pluginSections, ...adminSections].find((x) => x.id === section);
    const group = (title: string, items: SectionInfo[]) =>
      items.length > 0 && (
        <div className="mobile-settings-group">
          <div className="mobile-settings-group-title">{title}</div>
          <div className="mobile-settings-list">
            {items.map((x) => (
              <button
                key={x.id}
                className="mobile-settings-row"
                onClick={() => {
                  setSection(x.id);
                  setListOpen(false);
                }}
              >
                <span className="mobile-settings-icon">{x.icon}</span>
                <span className="mobile-settings-label">{x.label}</span>
                <ChevronRight size={18} className="mobile-settings-chevron" />
              </button>
            ))}
          </div>
        </div>
      );
    return (
      <Modal onClose={onClose} className="mod-settings mod-mobile-settings">
        <div className="mobile-settings">
          <div className="mobile-settings-header">
            {listOpen ? (
              <span className="mobile-settings-header-side" />
            ) : (
              <button className="clickable-icon mobile-settings-header-side" aria-label="All settings" onClick={() => setListOpen(true)}>
                <ChevronLeft size={22} />
              </button>
            )}
            <div className="mobile-settings-title">{listOpen ? "Settings" : current?.label}</div>
            <button className="clickable-icon mobile-settings-header-side" aria-label="Close settings" onClick={onClose}>
              <X size={22} />
            </button>
          </div>
          <div className="mobile-settings-body" data-scroll="y">
            {listOpen ? (
              <>
                {group("Options", sections)}
                {group("Community plugins", pluginSections)}
                {group("Server (admin)", adminSections)}
              </>
            ) : (
              content
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} className="mod-settings">
      <div className="vertical-tabs-container">
        <div className="vertical-tab-header">
          <div className="vertical-tab-header-group-title">Options</div>
          {sections.map((s) => (
            <NavItem key={s.id} label={s.label} active={section === s.id} onClick={() => setSection(s.id)} />
          ))}
          {pluginSections.length > 0 && <div className="vertical-tab-header-group-title">Community plugins</div>}
          {pluginSections.map((s) => (
            <NavItem key={s.id} label={s.label} active={section === s.id} onClick={() => setSection(s.id)} />
          ))}
          {adminSections.length > 0 && <div className="vertical-tab-header-group-title">Server (admin)</div>}
          {adminSections.map((s) => (
            <NavItem key={s.id} label={s.label} active={section === s.id} onClick={() => setSection(s.id)} />
          ))}
        </div>
        <div className="vertical-tab-content" data-scroll="y">{content}</div>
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
      <Setting name="Lock folders again after" description="For folders with a passphrase, when the app is not used. Closing or reloading the page always locks them.">
        <Select
          aria-label="Lock folders again after"
          value={s.lockAfter}
          options={[
            { value: 5, label: "5 minutes" },
            { value: 15, label: "15 minutes" },
            { value: 60, label: "1 hour" },
            { value: 0, label: "Never" },
          ]}
          onChange={(lockAfter) => updateSettings({ lockAfter })}
        />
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
        <Select
          aria-label="Base color scheme"
          value={s.theme}
          options={[
            { value: "dark", label: "Dark", icon: <Moon size={16} /> },
            { value: "light", label: "Light", icon: <Sun size={16} /> },
          ]}
          onChange={(theme) => updateSettings({ theme })}
        />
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

function VaultSettings({ initialVaultId }: { initialVaultId?: string }) {
  const ws = useWorkspace();
  const [selected, setSelected] = useState(initialVaultId ?? ws.vault.id);
  const vault = ws.vaults.find((v) => v.id === selected) ?? ws.vault;
  const current = vault.id === ws.vault.id;

  const rename = async () => {
    const name = await ws.askText("Rename vault", vault.name);
    if (!name || name === vault.name) return;
    try {
      await api.vaults.rename(vault.id, name);
      location.reload();
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  const exportOn = useFeature("export");
  /** @param id Without it, all vaults. */
  const downloadZip = async (id?: string) => {
    try {
      await ws.saves.flush();
      saveFromServer(api.files.zipUrl(id));
      ws.notice("Your zip file is being made. The download starts in a moment.");
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  const remove = async () => {
    const ok = await ws.askConfirm(
      `Delete vault "${vault.name}"?`,
      "All notes in this vault will be deleted permanently. This cannot be undone.",
      "Delete",
    );
    if (!ok) return;
    await api.vaults.remove(vault.id);
    if (current) localStorage.removeItem("notesvault.lastVault");
    location.reload();
  };

  const create = async () => {
    const name = await ws.askText("Vault name", "New vault");
    if (!name) return;
    try {
      ws.switchVault((await api.vaults.create(name)).id);
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  return (
    <>
      <h2>Vaults</h2>
      <p className="setting-item-description">Pick a vault to see its settings. Each vault has its own notes and its own GitHub sync.</p>
      <div className="gh-vault-list" role="tablist" aria-label="Vaults">
        {ws.vaults.map((v) => (
          <VaultStatusRow
            key={v.id}
            id={v.id}
            name={v.name}
            current={v.id === ws.vault.id}
            active={v.id === vault.id}
            onSelect={() => setSelected(v.id)}
          />
        ))}
      </div>
      <div className="setting-actions vault-list-actions">
        <button onClick={create}>New vault</button>
      </div>
      {exportOn && (
        <Setting name="Download all vaults" description="One zip file with a folder for each vault: all notes, folders and attachments. Locked folders stay encrypted in it.">
          <button onClick={() => void downloadZip()}>Download all</button>
        </Setting>
      )}

      <h3 className="vault-settings-title">{vault.name}</h3>
      <Setting name="Vault" description={current ? "This is the open vault." : "Open it to see and edit its notes."}>
        {!current && (
          <button className="mod-cta" onClick={() => ws.switchVault(vault.id)}>
            Open vault
          </button>
        )}
      </Setting>
      <Setting name="Name">
        <button onClick={rename}>Rename</button>
      </Setting>
      {exportOn && (
        <Setting name="Download" description="Only this vault, as a zip file.">
          <button onClick={() => void downloadZip(vault.id)}>Download vault</button>
        </Setting>
      )}

      <h3 className="vault-settings-title">GitHub sync</h3>
      <GitHubVaultPanel key={vault.id} vaultId={vault.id} vaultName={vault.name} />

      <KeptFiles />

      <h3 className="vault-settings-title">Danger zone</h3>
      <Setting name="Delete this vault" description="Deletes every note and attachment in it, on this server and on the linked servers that get its changes.">
        <button className="mod-warning" onClick={remove}>
          Delete vault
        </button>
      </Setting>
    </>
  );
}

function AccountSettings() {
  const ws = useWorkspace();
  const router = useRouter();
  const fingerprint = useFingerprint();
  return (
    <>
      <h2>Account</h2>
      <Setting name="Signed in as" description={ws.email}>
        <button
          onClick={async () => {
            try {
              await signOut(ws.saves);
              router.replace("/login");
            } catch (e) {
              ws.notice((e as Error).message);
            }
          }}
        >
          Log out
        </button>
      </Setting>
      {fingerprint !== "none" && (
        <Setting name="Fingerprint" description="Ask for your fingerprint when the app opens, and sign in with it. For this device only; your password is kept on it, encrypted.">
          <Toggle label="Fingerprint" value={fingerprint === "on"} onChange={(on) => setFingerprint(on, ws.email)} />
        </Setting>
      )}
    </>
  );
}
